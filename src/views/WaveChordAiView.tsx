import React, { useEffect, useRef, useState } from 'react';
import { ArrowUp, Loader2, RotateCcw, Sparkles } from 'lucide-react';
import { AppIcon } from '../components/AppIcon';
import { TrackRow } from '../components/TrackRow';
import { useWaveChord } from '../context/WaveChordContext';
import { useKeyboardViewportInset } from '../hooks/useKeyboardOpen';
import { triggerHaptic } from '../lib/haptics';
import { WAVECHORD_AI_LOGO } from '../lib/homeHeader';
import { loadDislikedTrackIds } from '../lib/playlistPins';
import type { AiConversationTurn, AiDiscoveryResponse } from '../types/music';

const EXAMPLE_PROMPTS = [
  'Play some American pop songs',
  'Recommend Korean R&B',
  'Find Japanese city pop',
  'Play Telugu romantic songs',
  'Mix English and Telugu songs',
  'Recommend songs similar to The Weeknd',
  'Find worldwide trending hip-hop',
  'Recommend songs similar to my favorites',
];

interface WaveChordAiViewProps {
  isOverlay?: boolean;
  onClose?: () => void;
}

export const WaveChordAiView: React.FC<WaveChordAiViewProps> = ({
  isOverlay = false,
  onClose,
}) => {
  const {
    user,
    preferences,
    history,
    combinedHistory,
    likedTracks,
    favoriteArtists,
    recentSearches,
    ytMusicStatus,
    ytMusicLibrary,
    currentTrack,
    nowPlayingOpen,
    playlistModalTrack,
    accountMenuOpen,
    playTrack,
    createPlaylist,
    setActiveSection,
    setSelectedPlaylistId,
    aiMessages,
    setAiMessages,
    aiDraftPrompt,
    setAiDraftPrompt,
    clearAiConversation,
    closeAiOverlay,
  } = useWaveChord();

  const { keyboardOpen, keyboardInsetPx } = useKeyboardViewportInset();
  const [submitting, setSubmitting] = useState(false);
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const handleClose = onClose || closeAiOverlay;

  // Support Escape key on hardware keyboards when opened as overlay
  useEffect(() => {
    if (!isOverlay) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (e.defaultPrevented || nowPlayingOpen || playlistModalTrack || accountMenuOpen) return;
        e.preventDefault();
        handleClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOverlay, handleClose, nowPlayingOpen, playlistModalTrack, accountMenuOpen]);

  // Smoothly scroll conversation thread to bottom when new turns arrive or resolve
  const lastTurn = aiMessages[aiMessages.length - 1];
  useEffect(() => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const raf = window.requestAnimationFrame(() => {
      el.scrollTo({
        top: el.scrollHeight,
        behavior: preferences.reduceMotion ? 'auto' : 'smooth',
      });
    });
    return () => window.cancelAnimationFrame(raf);
  }, [aiMessages.length, lastTurn?.loading, lastTurn?.response, lastTurn?.error, preferences.reduceMotion]);

  const runDiscovery = async (inputPrompt: string) => {
    const clean = inputPrompt.trim();
    if (!clean || submitting) return;

    const turnId = `ai_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    const priorHistory = aiMessages
      .filter((t) => t.response && !t.error)
      .slice(-4)
      .map((t) => ({
        prompt: t.prompt,
        playlistTitle: t.response?.playlistTitle,
        summary: t.response?.summary,
        languages: t.response?.languages,
      }));

    setAiDraftPrompt('');
    setSubmitting(true);
    setAiMessages((prev) => [
      ...prev,
      {
        id: turnId,
        prompt: clean,
        createdAt: Date.now(),
        loading: true,
        error: null,
        response: null,
      },
    ]);

    try {
      const historySource = combinedHistory.length > 0 ? combinedHistory : history;
      const recentArtists = Array.from(
        new Set([
          ...historySource.map((h) => h.track.artist).filter(Boolean),
          ...favoriteArtists.map((a) => a.name).filter(Boolean),
        ])
      ).slice(0, 12);

      const recentTracks = historySource
        .map((h) => `${h.track.title} by ${h.track.artist}`)
        .slice(0, 8);

      const likedTitles = likedTracks
        .map((t) => `${t.title} by ${t.artist}`)
        .slice(0, 12);

      const ytmPlaylists = (ytMusicLibrary?.playlists || [])
        .map((p) => p.title)
        .filter(Boolean)
        .slice(0, 8);

      const dislikedIds = loadDislikedTrackIds(user?.uid || 'default');

      const res = await fetch('/api/ai/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: clean,
          preferredLanguages: preferences.preferredLanguages,
          musicRegion: preferences.musicRegion,
          recentArtists,
          recentTracks,
          likedTitles,
          recentSearches: recentSearches.slice(0, 8),
          ytmPlaylists,
          ytmConnected: Boolean(ytMusicStatus?.connected),
          dislikedIds,
          conversationHistory: priorHistory,
          explicitFilter: preferences.explicitFilter,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'WaveChord AI request failed.');
      }
      const discovery = data as AiDiscoveryResponse;
      setAiMessages((prev) =>
        prev.map((turn) =>
          turn.id === turnId
            ? { ...turn, loading: false, error: null, response: discovery }
            : turn
        )
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to reach WaveChord AI.';
      setAiMessages((prev) =>
        prev.map((turn) =>
          turn.id === turnId
            ? { ...turn, loading: false, error: message, response: null }
            : turn
        )
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleSavePlaylist = async (res: AiDiscoveryResponse) => {
    if (!res || res.tracks.length === 0) return;
    const pl = await createPlaylist(res.playlistTitle, res.summary, res.tracks);
    setSelectedPlaylistId(pl.id);
    setActiveSection('playlists');
  };

  const renderTurn = (turn: AiConversationTurn) => (
    <div key={turn.id} className="space-y-4">
      {/* User Prompt Bubble */}
      <div className="flex justify-end">
        <div
          style={{ backgroundColor: 'var(--wc-accent)', color: 'var(--wc-accent-fg)' }}
          className="max-w-[85%] sm:max-w-[75%] rounded-2xl rounded-tr-md px-4 py-2.5 text-sm font-medium shadow-sm leading-relaxed"
        >
          {turn.prompt}
        </div>
      </div>

      {/* Loading Skeleton */}
      {turn.loading && (
        <div className="rounded-[22px] wc-glass-group p-5 space-y-3.5">
          <div className="h-5 w-44 rounded-full wc-glass-skeleton" />
          <div className="h-4 w-3/4 rounded-full wc-glass-skeleton" />
          <div className="space-y-2.5 pt-1">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-14 rounded-2xl wc-glass-skeleton" />
            ))}
          </div>
        </div>
      )}

      {/* Error State */}
      {turn.error && !turn.loading && (
        <div className="flex items-start justify-between gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/10 p-4 text-sm text-rose-700 dark:text-rose-200">
          <div className="flex items-start gap-3 min-w-0">
            <AppIcon name="unavailable" className="w-5 h-5 shrink-0 mt-0.5" />
            <div className="space-y-1 min-w-0">
              <p className="font-medium">WaveChord AI unavailable</p>
              <p className="text-xs opacity-90">{turn.error}</p>
            </div>
          </div>
          <button
            type="button"
            disabled={submitting}
            onClick={() => runDiscovery(turn.prompt)}
            className="shrink-0 rounded-xl px-3 py-1.5 text-xs font-semibold bg-rose-500/20 hover:bg-rose-500/30 transition-colors"
          >
            Retry
          </button>
        </div>
      )}

      {/* Resolved Live Results */}
      {turn.response && !turn.loading && (
        <div className="space-y-3.5">
          <div className="rounded-2xl wc-card-surface p-4 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
              <div className="space-y-1.5 min-w-0">
                <p className="text-xs font-medium text-amber-600 dark:text-amber-400">
                  {turn.response.mood} · {turn.response.tracks.length} playable tracks resolved
                </p>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-zinc-900 dark:text-zinc-100">
                  {turn.response.playlistTitle}
                </h2>
                <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  {turn.response.summary}
                </p>
              </div>

              {turn.response.tracks.length > 0 && (
                <div className="flex items-center gap-2 shrink-0 flex-wrap">
                  <button
                    type="button"
                    onClick={() => playTrack(turn.response!.tracks[0], turn.response!.tracks)}
                    style={{ backgroundColor: 'var(--wc-accent)', color: 'var(--wc-accent-fg)' }}
                    className="inline-flex items-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <AppIcon name="play" className="w-3.5 h-3.5" />
                    Play Session
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSavePlaylist(turn.response!)}
                    className="inline-flex items-center gap-1.5 rounded-xl wc-glass-control px-3.5 py-2.5 text-xs font-medium text-zinc-800 dark:text-zinc-200 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <AppIcon name="playlist" className="w-3.5 h-3.5" />
                    Save Playlist
                  </button>
                </div>
              )}
            </div>

            <div className="text-xs text-zinc-500 pt-2 border-t border-zinc-900/[0.06] dark:border-white/[0.07]">
              Resolved search queries: {turn.response.intents.join(' · ')}
            </div>
          </div>

          {turn.response.tracks.length === 0 ? (
            <p className="rounded-2xl wc-card-surface p-8 text-center text-sm text-zinc-500">
              No matching tracks were returned by the active catalogs for this request. Try broadening the prompt.
            </p>
          ) : (
            <div className="rounded-2xl wc-card-surface p-2 divide-y divide-zinc-900/[0.06] dark:divide-white/[0.06]">
              {turn.response.tracks.map((track, idx) => (
                <TrackRow
                  key={`${turn.id}_${track.id}`}
                  track={track}
                  index={idx}
                  contextQueue={turn.response!.tracks}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );

  // Dynamic bottom clearance for the sticky composer so it never overlaps MobileFloatingDock, PlayerBar, or keyboard
  const overlayBottomPaddingClass = keyboardOpen
    ? 'pt-2.5'
    : currentTrack
    ? 'pt-2.5 pb-[calc(150px+env(safe-area-inset-bottom,0px))] md:pb-[98px]'
    : 'pt-2.5 pb-[calc(88px+env(safe-area-inset-bottom,0px))] md:pb-6';

  const composerStyle =
    isOverlay && keyboardOpen
      ? {
          paddingBottom:
            keyboardInsetPx > 0
              ? `${keyboardInsetPx + 10}px`
              : 'calc(12px + env(safe-area-inset-bottom, 0px))',
        }
      : undefined;

  if (isOverlay) {
    return (
      <div className="flex-1 min-h-0 flex flex-col w-full max-w-4xl mx-auto">
        {/* Sticky Mobile/Overlay Header with Official AI Logo & Close Button */}
        <header className="shrink-0 flex items-center justify-between gap-3 px-4 sm:px-6 pt-[calc(env(safe-area-inset-top,0px)+12px)] pb-3 border-b border-black/[0.06] dark:border-white/[0.08]">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-2xl wc-card-surface flex items-center justify-center shrink-0">
              <img
                src={WAVECHORD_AI_LOGO}
                alt="WaveChord AI"
                className="w-[26px] h-[24px] object-contain select-none pointer-events-none brightness-0 opacity-85 dark:[filter:none] dark:opacity-95"
                draggable={false}
              />
            </div>
            <div className="min-w-0">
              <h1 className="font-display text-lg sm:text-xl font-bold tracking-tight text-zinc-950 dark:text-white truncate">
                WaveChord AI
              </h1>
              <p className="text-[11.5px] text-zinc-500 dark:text-zinc-400 truncate">
                Worldwide personalized music discovery
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {aiMessages.length > 0 && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => {
                  triggerHaptic('selection');
                  clearAiConversation();
                }}
                aria-label="New conversation"
                title="New conversation"
                className="w-11 h-11 rounded-full wc-glass-control flex items-center justify-center text-zinc-700 dark:text-zinc-200 active:scale-95 transition-transform disabled:opacity-45 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                inputRef.current?.blur();
                handleClose();
              }}
              aria-label="Close WaveChord AI"
              className="w-11 h-11 rounded-full wc-floating-glass-btn flex items-center justify-center text-zinc-900 dark:text-white active:scale-95 transition-transform cursor-pointer"
            >
              <AppIcon name="close" className="w-5 h-5" />
            </button>
          </div>
        </header>

        {/* Scrollable Conversation Area */}
        <div
          ref={scrollContainerRef}
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 py-4 space-y-6"
        >
          {aiMessages.length === 0 ? (
            <div className="space-y-6">
              <div className="rounded-2xl wc-card-surface p-5 space-y-2">
                <p className="text-sm font-semibold text-zinc-950 dark:text-white">
                  Ask for any vibe, language, genre, or artist
                </p>
                <p className="text-xs sm:text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                  Discover music across English, Korean, Japanese, Spanish, Telugu, Hindi, Tamil, and global scenes — personalized to your listening history and resolved live against playable catalogs.
                </p>
              </div>

              <div className="space-y-2.5">
                <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
                  Try a worldwide request
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {EXAMPLE_PROMPTS.map((example) => (
                    <button
                      key={example}
                      type="button"
                      disabled={submitting}
                      onClick={() => runDiscovery(example)}
                      className="rounded-xl wc-card-surface px-4 py-3 text-left text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:border-amber-500/50 hover:text-zinc-950 dark:hover:text-white active:scale-[0.985] transition-all cursor-pointer"
                    >
                      {example}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-6">{aiMessages.map(renderTurn)}</div>
          )}
        </div>

        {/* Keyboard-Safe Sticky Bottom Composer */}
        <div
          style={composerStyle}
          className={`shrink-0 px-4 sm:px-6 border-t border-black/[0.06] dark:border-white/[0.08] wc-canvas-bg/95 backdrop-blur-xl ${overlayBottomPaddingClass}`}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              inputRef.current?.blur();
              void runDiscovery(aiDraftPrompt);
            }}
            className="flex items-center gap-2"
          >
            <div className="relative flex-1 min-w-0 h-12 rounded-full wc-glass-input flex items-center pl-4 pr-1.5 gap-2">
              <Sparkles className="w-4 h-4 text-amber-500 shrink-0 pointer-events-none" />
              <input
                ref={inputRef}
                type="text"
                value={aiDraftPrompt}
                onChange={(e) => setAiDraftPrompt(e.target.value)}
                maxLength={400}
                placeholder="Ask for songs, moods, languages, or artists..."
                aria-label="Ask WaveChord AI for songs, moods, languages, or artists"
                className="flex-1 min-w-0 h-full bg-transparent border-0 outline-none text-[15px] text-zinc-950 dark:text-white placeholder:text-zinc-500 dark:placeholder:text-zinc-400"
              />
            </div>
            <button
              type="submit"
              disabled={submitting || !aiDraftPrompt.trim()}
              aria-label="Send message to WaveChord AI"
              style={{ backgroundColor: 'var(--wc-accent)', color: 'var(--wc-accent-fg)' }}
              className="w-12 h-12 rounded-full inline-flex items-center justify-center transition-opacity hover:opacity-90 disabled:opacity-40 shrink-0 cursor-pointer"
            >
              {submitting ? (
                <Loader2 className="w-5 h-5 animate-spin" />
              ) : (
                <ArrowUp className="w-5 h-5" />
              )}
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 pb-12 max-w-4xl pt-[calc(env(safe-area-inset-top,0px)+16px)] sm:pt-0">
      <div className="flex items-start justify-between gap-4 pr-12 sm:pr-0">
        <div>
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Natural-Language Music Curation
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-zinc-900 dark:text-zinc-100 mt-1">
            WaveChord AI
          </h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400 mt-2 max-w-2xl leading-relaxed">
            Describe any mood, worldwide language, genre, or artist direction. Gemini translates your request into targeted search intents and resolves every track live against active streaming catalogs.
          </p>
        </div>
        {aiMessages.length > 0 && (
          <button
            type="button"
            disabled={submitting}
            onClick={clearAiConversation}
            className="inline-flex items-center gap-1.5 rounded-xl wc-glass-control px-3.5 py-2 text-xs font-medium text-zinc-700 dark:text-zinc-200 shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            New Chat
          </button>
        )}
      </div>

      {/* Conversation History */}
      {aiMessages.length > 0 && (
        <div ref={scrollContainerRef} className="space-y-6">
          {aiMessages.map(renderTurn)}
        </div>
      )}

      {/* Prompt Input */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runDiscovery(aiDraftPrompt);
        }}
        className="flex flex-col sm:flex-row gap-3"
      >
        <div className="relative flex-1">
          <Sparkles className="w-4 h-4 text-amber-500 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={inputRef}
            type="text"
            value={aiDraftPrompt}
            onChange={(e) => setAiDraftPrompt(e.target.value)}
            maxLength={400}
            placeholder="Ask for a mood, language, artist, or worldwide playlist..."
            className="w-full rounded-2xl wc-glass-input pl-11 pr-4 py-3.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500"
          />
        </div>
        <button
          type="submit"
          disabled={submitting || !aiDraftPrompt.trim()}
          style={{ backgroundColor: 'var(--wc-accent)', color: 'var(--wc-accent-fg)' }}
          className="inline-flex items-center justify-center gap-2 rounded-2xl px-6 py-3.5 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-45 whitespace-nowrap shrink-0 cursor-pointer"
        >
          {submitting ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Curating...
            </>
          ) : (
            <>
              Discover
              <AppIcon name="forward" className="w-4 h-4" />
            </>
          )}
        </button>
      </form>

      {/* Curated Starters */}
      <div className="space-y-2.5">
        <p className="text-xs font-medium text-zinc-500">Try a worldwide request</p>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {EXAMPLE_PROMPTS.map((example) => (
            <button
              key={example}
              type="button"
              disabled={submitting}
              onClick={() => runDiscovery(example)}
              className="rounded-xl wc-card-surface px-4 py-3 text-left text-xs font-medium text-zinc-700 dark:text-zinc-300 hover:border-amber-500/50 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors cursor-pointer"
            >
              {example}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};
