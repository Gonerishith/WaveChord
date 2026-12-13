import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  FileText,
  Languages,
  Loader2,
  Maximize2,
  Music,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { audioEngine } from '../lib/audioEngine';
import { romanizeText } from '../utils/romanize';
import { translateLyricLines } from '../lib/translationService';
import type { LyricLine } from '../types/music';

interface SyncedLyricsPanelProps {
  minimalSplit?: boolean;
  immersive?: boolean;
  onToggleFullscreen?: () => void;
  onShareTrack?: () => void;
  onTapEmptyArea?: () => void;
  onLyricSeek?: () => void;
  onUserScroll?: () => void;
}

interface TimedWordToken {
  text: string;
  start: number;
  end: number;
}

export const SyncedLyricsPanel: React.FC<SyncedLyricsPanelProps> = ({
  minimalSplit = false,
  immersive = false,
  onToggleFullscreen,
  onTapEmptyArea,
  onLyricSeek,
  onUserScroll,
}) => {
  const {
    currentTrack,
    currentTime,
    isPlaying,
    playbackSpeed,
    lyrics,
    lyricsLoading,
    seekTo,
    importTrackLrc,
    preferences,
  } = useWaveChord();

  const [isTranslated, setIsTranslated] = useState(false);
  const [translating, setTranslating] = useState(false);
  const [translatedLines, setTranslatedLines] = useState<LyricLine[] | null>(null);

  useEffect(() => {
    setIsTranslated(false);
    setTranslatedLines(null);
  }, [currentTrack?.id]);

  const handleToggleTranslate = async (e: React.MouseEvent) => {
    e.stopPropagation();
    if (isTranslated) {
      setIsTranslated(false);
      return;
    }
    if (!lyrics?.lines || lyrics.lines.length === 0) return;
    setTranslating(true);
    try {
      const res = await translateLyricLines(lyrics.lines, preferences.translationLanguage || 'en');
      setTranslatedLines(res);
      setIsTranslated(true);
    } catch {
      // Retain original lyrics on failure
    } finally {
      setTranslating(false);
    }
  };

  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const wordSpanRefs = useRef<(HTMLSpanElement | null)[]>([]);

  const isUserScrollingRef = useRef(false);
  const isProgrammaticScrollRef = useRef(false);
  const userScrollTimerRef = useRef<number | null>(null);
  const programmaticScrollTimerRef = useRef<number | null>(null);

  // Playback clock anchors for smooth 60 FPS word/letter interpolation
  const anchorTimeRef = useRef(currentTime);
  const anchorPerfRef = useRef(performance.now());
  const playbackSpeedRef = useRef(playbackSpeed || 1);
  const isPlayingRef = useRef(isPlaying);
  const offsetSecRef = useRef((preferences.lyricsOffsetMs || 0) / 1000);
  const requiresVisibleVideoRef = useRef(Boolean(currentTrack?.capabilities.requiresVisibleVideo));

  const offsetSec = (preferences.lyricsOffsetMs || 0) / 1000;
  offsetSecRef.current = offsetSec;
  playbackSpeedRef.current = playbackSpeed || 1;
  isPlayingRef.current = isPlaying;
  requiresVisibleVideoRef.current = Boolean(currentTrack?.capabilities.requiresVisibleVideo);

  useEffect(() => {
    anchorTimeRef.current = currentTime;
    anchorPerfRef.current = performance.now();
  }, [currentTime, currentTrack?.id]);

  const getLiveEffectiveTime = useCallback(() => {
    let rawTime = anchorTimeRef.current;
    if (isPlayingRef.current) {
      if (!requiresVisibleVideoRef.current && audioEngine.isPlayingNative()) {
        rawTime = audioEngine.getAccurateCurrentTime();
      } else {
        const elapsed = ((performance.now() - anchorPerfRef.current) / 1000) * playbackSpeedRef.current;
        rawTime = anchorTimeRef.current + Math.min(elapsed, 0.5);
      }
    }
    return Math.max(0, rawTime + offsetSecRef.current);
  }, []);

  const effectiveTime = Math.max(0, currentTime + offsetSec);

  const activeLineIdx = useMemo(() => {
    if (!lyrics || lyrics.status !== 'synced' || lyrics.lines.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < lyrics.lines.length; i++) {
      if (effectiveTime + 0.12 >= lyrics.lines[i].time) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [lyrics, effectiveTime]);

  // Compute timed word tokens for the active line:
  // - Uses genuine word/syllable timestamps when available (Enhanced LRC / word-timed TTML)
  // - Falls back to proportional render-time line-interval tokens when only line timestamps exist
  const activeWordTokens = useMemo<TimedWordToken[]>(() => {
    if (!lyrics || lyrics.status !== 'synced' || activeLineIdx < 0) return [];
    const line = lyrics.lines[activeLineIdx];
    if (!line) return [];

    const nextLineTime =
      line.endTime ??
      (activeLineIdx + 1 < lyrics.lines.length ? lyrics.lines[activeLineIdx + 1].time : line.time + 4);

    if (line.words && line.words.length > 0) {
      return line.words.map((w, wi) => {
        const start = w.time;
        const rawEnd =
          w.endTime ??
          (wi + 1 < line.words!.length ? line.words![wi + 1].time : nextLineTime);
        return {
          text: romanizeText(w.text),
          start,
          end: Math.max(start + 0.08, rawEnd),
        };
      });
    }

    const lineText = romanizeText(line.text);
    const rawWords = lineText.trim().split(/\s+/).filter(Boolean);
    if (rawWords.length === 0) return [];

    const lineStart = line.time;
    const rawGap = Math.max(0.8, nextLineTime - lineStart);
    // Estimate active vocal span inside the genuine [lineStart, nextLineTime] interval
    const vocalSpan = Math.min(rawGap, Math.max(1.8, lineText.length * 0.11));
    const totalWeight = rawWords.reduce((sum, word) => sum + word.length + 1, 0);

    let cursor = lineStart;
    return rawWords.map((word) => {
      const share = ((word.length + 1) / Math.max(1, totalWeight)) * vocalSpan;
      const start = cursor;
      const end = Math.max(start + 0.08, start + share);
      cursor = end;
      return { text: word, start, end };
    });
  }, [lyrics, activeLineIdx]);

  const syncWordGradients = useCallback(
    (timeSec: number) => {
      for (let i = 0; i < activeWordTokens.length; i++) {
        const el = wordSpanRefs.current[i];
        if (!el) continue;
        const token = activeWordTokens[i];
        const wordProgress = Math.max(
          0,
          Math.min(1, (timeSec - token.start) / Math.max(0.06, token.end - token.start))
        );
        const pct = wordProgress * 100;
        const edgeStart = wordProgress <= 0 ? 0 : wordProgress >= 1 ? 100 : Math.max(0, pct - 8);
        const edgeEnd = wordProgress <= 0 ? 0 : wordProgress >= 1 ? 100 : Math.min(100, pct + 8);
        el.style.setProperty('--p', `${edgeStart.toFixed(2)}%`);
        el.style.setProperty('--p-soft', `${edgeEnd.toFixed(2)}%`);
      }
    },
    [activeWordTokens]
  );

  // Immediately synchronize gradient positions on seek, pause, offset change, or active line switch
  useLayoutEffect(() => {
    syncWordGradients(getLiveEffectiveTime());
  }, [syncWordGradients, getLiveEffectiveTime, currentTime, offsetSec, activeLineIdx]);

  // Smooth 60 FPS progressive letter-by-letter animation while music is playing (freezes immediately on pause)
  useEffect(() => {
    if (!isPlaying || activeLineIdx < 0 || activeWordTokens.length === 0) {
      syncWordGradients(getLiveEffectiveTime());
      return;
    }

    let rafId = 0;
    const tick = () => {
      syncWordGradients(getLiveEffectiveTime());
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [isPlaying, activeLineIdx, activeWordTokens, syncWordGradients, getLiveEffectiveTime, offsetSec]);

  const scrollActiveLineIntoPosition = useCallback(
    (smooth = true) => {
      const viewport = viewportRef.current;
      const lineEl = activeLineRef.current;
      if (!viewport || !lineEl) return;

      const targetTop = Math.max(0, lineEl.offsetTop - viewport.clientHeight * 0.36);
      isProgrammaticScrollRef.current = true;
      if (programmaticScrollTimerRef.current) {
        window.clearTimeout(programmaticScrollTimerRef.current);
      }
      viewport.scrollTo({
        top: targetTop,
        behavior: smooth && !preferences.reduceMotion ? 'smooth' : 'auto',
      });
      programmaticScrollTimerRef.current = window.setTimeout(() => {
        isProgrammaticScrollRef.current = false;
      }, 450);
    },
    [preferences.reduceMotion]
  );

  useEffect(() => {
    isUserScrollingRef.current = false;
    if (viewportRef.current) {
      viewportRef.current.scrollTo({ top: 0, behavior: 'auto' });
    }
  }, [currentTrack?.id]);

  useEffect(() => {
    if (!isUserScrollingRef.current && activeLineIdx >= 0) {
      scrollActiveLineIntoPosition(true);
    }
  }, [activeLineIdx, scrollActiveLineIntoPosition]);

  useEffect(() => {
    if (!isUserScrollingRef.current && activeLineIdx >= 0) {
      const t = window.setTimeout(() => {
        scrollActiveLineIntoPosition(true);
      }, 180);
      return () => window.clearTimeout(t);
    }
  }, [immersive, activeLineIdx, scrollActiveLineIntoPosition]);

  useEffect(() => {
    return () => {
      if (userScrollTimerRef.current) window.clearTimeout(userScrollTimerRef.current);
      if (programmaticScrollTimerRef.current) window.clearTimeout(programmaticScrollTimerRef.current);
    };
  }, []);

  const markGenuineUserScroll = () => {
    if (isProgrammaticScrollRef.current) return;
    isUserScrollingRef.current = true;
    onUserScroll?.();
    if (userScrollTimerRef.current) window.clearTimeout(userScrollTimerRef.current);
    userScrollTimerRef.current = window.setTimeout(() => {
      isUserScrollingRef.current = false;
      scrollActiveLineIntoPosition(true);
    }, 2600);
  };

  if (!currentTrack) return null;

  const activeProviderTitle = lyrics?.attribution || lyrics?.sourceLabel || 'WaveChord';
  const sourceCaption =
    lyrics?.status === 'synced'
      ? lyrics.source === 'local-lrc'
        ? lyrics.hasWordTimestamps
          ? 'Word-synced local lyrics'
          : 'Line-synced local lyrics'
        : lyrics.hasWordTimestamps
        ? `Word-synced via ${activeProviderTitle}`
        : `Line-synced via ${activeProviderTitle}`
      : lyrics?.status === 'plain'
      ? `Plain lyrics via ${activeProviderTitle}`
      : 'Lyrics not available · Load .LRC';

  const baseFontSize = minimalSplit ? 26 : 24;

  return (
    <div
      onClick={() => onTapEmptyArea?.()}
      className="relative flex flex-col h-full w-full min-h-0 overflow-hidden select-none"
      style={{
        background: 'transparent',
        border: 'none',
        boxShadow: 'none',
        borderRadius: 0,
        backdropFilter: 'none',
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".lrc,.ttml,.xml,.txt"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) importTrackLrc(currentTrack.id, f);
          e.target.value = '';
        }}
      />

      {/* Desktop split column subtle header only */}
      {!minimalSplit && (
        <div
          className="flex items-center justify-between gap-2 pb-3 shrink-0 px-2"
          style={{ background: 'transparent' }}
        >
          <div className="text-xs text-white/70 truncate">{sourceCaption}</div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={handleToggleTranslate}
              disabled={translating || !lyrics?.lines || lyrics.lines.length === 0}
              title={`Translate lyrics into ${preferences.translationLanguage || 'English'}`}
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[11px] font-semibold transition-all active:scale-95 whitespace-nowrap ${
                isTranslated
                  ? 'bg-amber-500/25 text-amber-200 border border-amber-500/35 shadow-sm'
                  : 'wc-glass-control text-white/90 hover:text-white'
              } ${translating ? 'opacity-60 cursor-wait' : ''}`}
            >
              <Languages className="w-3.5 h-3.5" />
              {translating ? 'Translating…' : isTranslated ? 'Translated' : 'Translate'}
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                fileInputRef.current?.click();
              }}
              className="inline-flex items-center gap-1.5 rounded-full wc-glass-control px-3 py-1.5 text-[11px] font-semibold text-white active:scale-95 transition-all whitespace-nowrap"
            >
              <FileText className="w-3.5 h-3.5" />
              Import .LRC
            </button>
            {onToggleFullscreen && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleFullscreen();
                }}
                aria-label="Full-screen lyrics"
                className="w-8 h-8 rounded-full wc-glass-control flex items-center justify-center text-white active:scale-95 transition-all"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* 100% Transparent Scrollable Synchronized Lyrics Viewport */}
      <div
        ref={viewportRef}
        onWheel={markGenuineUserScroll}
        onTouchMove={markGenuineUserScroll}
        onTouchStart={(e) => {
          if (viewportRef.current && viewportRef.current.scrollTop > 4) {
            e.stopPropagation();
          }
        }}
        className="relative flex-1 w-full min-h-0 overflow-y-auto py-4 px-1 no-scrollbar wc-scroll-mask-y"
        style={{
          background: 'transparent',
          border: 'none',
          boxShadow: 'none',
          borderRadius: 0,
          backdropFilter: 'none',
        }}
      >
        {lyricsLoading ? (
          <div className="h-full flex flex-col items-center justify-center gap-3 text-white/60">
            <Loader2 className="w-6 h-6 animate-spin" />
            <p className="text-xs">Loading synchronized lyrics…</p>
          </div>
        ) : lyrics?.status === 'synced' && (isTranslated ? (translatedLines && translatedLines.length > 0) : lyrics.lines.length > 0) ? (
          <div className="space-y-6 pt-6 pb-28">
            {(isTranslated && translatedLines ? translatedLines : lyrics.lines).map((line: LyricLine, idx: number) => {
              const isActive = idx === activeLineIdx;
              const isPast = activeLineIdx >= 0 && idx < activeLineIdx;
              const dist = activeLineIdx >= 0 ? Math.abs(idx - activeLineIdx) : 1;
              const lineText = isTranslated ? line.text : romanizeText(line.text);
              const shouldBlur = preferences.blurUnfocusedLyrics !== false;

              return (
                <button
                  key={`${line.time}_${idx}`}
                  ref={isActive ? activeLineRef : undefined}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    seekTo(Math.max(0, line.time - offsetSec));
                    onLyricSeek?.();
                  }}
                  style={{
                    fontSize: `${baseFontSize}px`,
                    lineHeight: 1.38,
                    wordBreak: 'normal',
                    overflowWrap: 'break-word',
                    background: 'transparent',
                    border: 'none',
                    boxShadow: 'none',
                    borderRadius: 0,
                    backdropFilter: 'none',
                  }}
                  className={`block w-fit max-w-full text-left font-sans transition-all duration-500 focus-visible:outline-none py-1 ${
                    isActive
                      ? 'font-extrabold opacity-100 scale-[1.01] origin-left'
                      : isPast
                      ? `text-white/40 font-bold opacity-60 ${shouldBlur ? 'blur-[1px]' : 'blur-none'} hover:text-white/75`
                      : dist === 1
                      ? `text-white/55 font-bold opacity-75 ${shouldBlur ? 'blur-[0.7px]' : 'blur-none'} hover:text-white/80`
                      : `text-white/35 font-semibold opacity-50 ${shouldBlur ? 'blur-[1.5px]' : 'blur-none'} hover:text-white/65`
                  }`}
                >
                  {isActive && !isTranslated && activeWordTokens.length > 0 ? (
                    <span className="flex flex-wrap gap-x-2 gap-y-0.5">
                      {activeWordTokens.map((token, wi) => (
                        <span
                          key={`${token.start}_${wi}`}
                          ref={(el) => {
                            wordSpanRefs.current[wi] = el;
                          }}
                          className="inline-block font-extrabold"
                          style={
                            {
                              '--p': '0%',
                              '--p-soft': '0%',
                              backgroundImage:
                                'linear-gradient(90deg, rgba(255, 255, 255, 1) var(--p), rgba(255, 255, 255, 0.38) var(--p-soft))',
                              WebkitBackgroundClip: 'text',
                              backgroundClip: 'text',
                              color: 'transparent',
                            } as React.CSSProperties
                          }
                        >
                          {token.text}
                        </span>
                      ))}
                    </span>
                  ) : (
                    lineText
                  )}
                </button>
              );
            })}
          </div>
        ) : lyrics?.status === 'plain' && lyrics.plainLyrics ? (
          <div className="space-y-4 py-6 pb-24">
            <p className="text-xs text-white/55">{lyrics.message}</p>
            <pre
              className="whitespace-pre-wrap font-sans text-lg leading-relaxed text-white/85"
              style={{ background: 'transparent' }}
            >
              {romanizeText(lyrics.plainLyrics)}
            </pre>
          </div>
        ) : (
          <div className="h-full flex flex-col items-center justify-center text-center gap-3 px-4 pb-12 max-w-md mx-auto">
            <Music className="w-10 h-10 text-white/35" />
            <p className="text-sm font-medium text-white/85">Lyrics not available</p>
            <p className="text-xs text-white/55 leading-relaxed">
              {lyrics?.message ||
                'No verified synchronized lyrics were found for this track. Attach a local .lrc file to enable timestamped lyrics.'}
            </p>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                fileInputRef.current?.click();
              }}
              className="mt-2 inline-flex items-center gap-2 rounded-full wc-glass-control px-4 py-2 text-xs font-semibold text-white active:scale-95 transition-all"
            >
              <FileText className="w-4 h-4" />
              Attach .LRC File
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
