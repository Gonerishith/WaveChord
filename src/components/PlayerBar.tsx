import React from 'react';
import {
  Loader2,
  Maximize2,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useWaveChord } from '../context/WaveChordContext';
import { prefersSystemReducedMotion } from '../lib/haptics';
import { AppIcon } from './AppIcon';
import { Artwork } from './Artwork';
import { AutoMarqueeText } from './AutoMarqueeText';
import { MarqueeTitle } from './MarqueeTitle';
import { formatTime } from './TrackRow';
// Use unified getBestArtworkUrl helper for desktop mini-player artwork
import { getBestArtworkCandidates, getBestArtworkUrl } from '../lib/audioMetadataExport';

interface PlayerBarProps {
  compact?: boolean;
}

export const PlayerBar: React.FC<PlayerBarProps> = ({ compact = false }) => {
  const {
    currentTrack,
    isPlaying,
    isBuffering,
    isResolvingPlayback,
    currentTime,
    duration,
    volume,
    muted,
    shuffle,
    repeatMode,
    setNowPlayingOpen,
    setNowPlayingTab,
    togglePlayPause,
    nextTrack,
    prevTrack,
    seekTo,
    setVolume,
    toggleMute,
    toggleShuffle,
    cycleRepeat,
    isTrackLiked,
    toggleLikeTrack,
    setPlaylistModalTrack,
    preferences,
    activeAudioInfo,
  } = useWaveChord();

  if (!currentTrack) return null;

  const liked = isTrackLiked(currentTrack.id);
  const currentArtwork = getBestArtworkUrl(currentTrack);
  const currentArtworkCandidates = getBestArtworkCandidates(currentTrack);
  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const volumePct = (muted ? 0 : volume) * 100;
  const loadingState = isResolvingPlayback || isBuffering;

  return (
    <>
      {/* Desktop Floating Liquid Glass Player Bar */}
      <footer
        className="hidden md:grid grid-cols-12 items-center gap-4 fixed bottom-3 left-[calc(16rem+16px)] right-4 z-40 h-[76px] px-5 rounded-[26px] wc-glass-playerbar wc-liquid-refract-pill wc-liquid-rim overflow-hidden transition-all duration-300"
      >
        {/* Artwork-derived subtle ambient wash inside floating desktop capsule */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-[26px] opacity-90"
          style={{
            backgroundImage:
              'radial-gradient(45% 180% at 10% 50%, rgba(var(--wc-dynamic-r), var(--wc-dynamic-g), var(--wc-dynamic-b), calc(var(--wc-lg-tint, 0.22) * 0.85)) 0%, transparent 72%)',
          }}
        />
        {/* Left: Track artwork & metadata */}
        <div className="relative z-10 col-span-4 flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              setNowPlayingTab('artwork');
              setNowPlayingOpen(true);
            }}
            aria-label="Open Now Playing screen"
            className="relative w-12 h-12 rounded-xl overflow-hidden shrink-0 ring-1 ring-black/[0.08] dark:ring-white/[0.14] shadow-sm hover:scale-[1.04] active:scale-95 transition-transform duration-200"
          >
            {preferences.miniPlayerArtTransitionEnabled &&
            !preferences.reduceMotion &&
            !prefersSystemReducedMotion() ? (
              <AnimatePresence mode="sync" initial={false}>
                <motion.div
                  key={currentTrack.id}
                  initial={{ opacity: 0, scale: 1.08 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.96 }}
                  transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
                  className="absolute inset-0"
                >
                  <Artwork key={currentTrack.id} imgKey={currentTrack.id} src={currentArtwork} fallbackUrls={currentArtworkCandidates} alt={currentTrack.title} className="w-12 h-12" rounded="rounded-xl" iconSize={18} />
                </motion.div>
              </AnimatePresence>
            ) : (
              <Artwork key={currentTrack.id} imgKey={currentTrack.id} src={currentArtwork} fallbackUrls={currentArtworkCandidates} alt={currentTrack.title} className="w-12 h-12" rounded="rounded-xl" iconSize={18} />
            )}
          </button>
          <div
            className="min-w-0 flex-1 cursor-pointer"
            onClick={() => {
              setNowPlayingTab('artwork');
              setNowPlayingOpen(true);
            }}
          >
            <div className="flex items-center gap-1.5 min-w-0">
              <MarqueeTitle
                title={currentTrack.title}
                trackKey={`bar_${currentTrack.id}`}
                className="text-[13.5px] font-semibold text-zinc-950 dark:text-white"
                gapPx={36}
                reduceMotion={preferences.reduceMotion}
              />
              {currentTrack.isExplicit && (
                <AppIcon name="explicit" className="w-3.5 h-3.5 text-zinc-400 shrink-0" title="Explicit" />
              )}
              {activeAudioInfo?.isLossless && (
                <AppIcon name="lossless" className="w-4 h-3.5 text-zinc-400 shrink-0" title="Lossless" />
              )}
            </div>
            <AutoMarqueeText
              as="p"
              text={
                isResolvingPlayback
                  ? 'Resolving full track...'
                  : isBuffering
                  ? 'Buffering...'
                  : currentTrack.artist
              }
              resetKey={`bar_art_${currentTrack.id}`}
              className="text-xs text-zinc-600 dark:text-zinc-400 mt-0.5"
              gapPx={32}
              reduceMotion={preferences.reduceMotion}
            />
          </div>
          <button
            type="button"
            onClick={() => toggleLikeTrack(currentTrack)}
            aria-label={liked ? 'Remove from favorites' : 'Favorite track'}
            className={`p-2 rounded-full transition-all active:scale-90 shrink-0 ${
              liked
                ? 'text-zinc-950 dark:text-white bg-black/[0.06] dark:bg-white/[0.12]'
                : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
            }`}
          >
            <AppIcon name="favorite" filled={liked} className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setPlaylistModalTrack(currentTrack)}
            aria-label="Add to playlist"
            className="p-2 rounded-full text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-90 transition-all shrink-0"
          >
            <AppIcon name="add" className="w-4 h-4" />
          </button>
        </div>

        {/* Center: Playback controls & seekable progress bar */}
        <div className="relative z-10 col-span-4 flex flex-col items-center gap-1.5">
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={toggleShuffle}
              aria-label="Toggle shuffle"
              className={`p-2 rounded-full transition-all active:scale-90 ${
                shuffle
                  ? 'wc-glass-chip-active text-zinc-950 dark:text-white'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
              }`}
            >
              <AppIcon name="shuffle" className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={prevTrack}
              aria-label="Previous track"
              className="p-2 rounded-full text-zinc-800 dark:text-zinc-200 hover:text-zinc-950 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-90 transition-all"
            >
              <AppIcon name="previous" className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={togglePlayPause}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              style={{ backgroundColor: 'var(--wc-accent)', color: 'var(--wc-accent-fg)' }}
              className="w-9 h-9 rounded-full flex items-center justify-center shadow-[0_6px_16px_rgba(0,0,0,0.16),inset_0_1px_0_rgba(255,255,255,0.3)] hover:scale-[1.06] active:scale-95 transition-transform duration-200"
            >
              {loadingState ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isPlaying ? (
                <AppIcon name="pause" className="w-4 h-4" />
              ) : (
                <AppIcon name="play" className="w-4 h-4 translate-x-0.5" />
              )}
            </button>
            <button
              type="button"
              onClick={nextTrack}
              aria-label="Next track"
              className="p-2 rounded-full text-zinc-800 dark:text-zinc-200 hover:text-zinc-950 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08] active:scale-90 transition-all"
            >
              <AppIcon name="next" className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={cycleRepeat}
              aria-label="Cycle repeat mode"
              className={`p-2 rounded-full transition-all active:scale-90 ${
                repeatMode !== 'off'
                  ? 'wc-glass-chip-active text-zinc-950 dark:text-white'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.08]'
              }`}
            >
              <AppIcon name={repeatMode === 'track' ? 'repeat-one' : 'repeat'} className="w-4 h-4" />
            </button>
          </div>

          <div className="w-full max-w-md flex items-center gap-2.5">
            <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 w-9 text-right">
              {formatTime(currentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={Math.max(duration, 1)}
              step={0.5}
              value={Math.min(currentTime, Math.max(duration, 1))}
              onChange={(e) => seekTo(Number(e.target.value))}
              aria-label="Seek audio progress"
              className="flex-1 wc-slider rounded-full h-1"
              style={{
                background: `linear-gradient(to right, var(--wc-accent, #f59e0b) ${progressPct}%, rgba(161, 161, 170, 0.28) ${progressPct}%)`,
              }}
            />
            <span className="text-[11px] font-mono tabular-nums text-zinc-500 dark:text-zinc-400 w-10 text-right">
              {preferences.showTotalDuration
                ? formatTime(duration)
                : `-${formatTime(Math.max(0, duration - currentTime))}`}
            </span>
          </div>
        </div>

        {/* Right: Lyrics, Queue, Volume, Fullscreen */}
        <div className="relative z-10 col-span-4 flex items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() => {
              setNowPlayingTab('lyrics');
              setNowPlayingOpen(true);
            }}
            title="Synced Lyrics"
            aria-label="Open synced lyrics"
            className="p-2 rounded-full text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.09] active:scale-90 transition-all"
          >
            <AppIcon name="lyrics" className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => {
              setNowPlayingTab('queue');
              setNowPlayingOpen(true);
            }}
            title="Playback Queue"
            aria-label="Open playback queue"
            className="p-2 rounded-full text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.09] active:scale-90 transition-all"
          >
            <AppIcon name="queue" className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2 w-28 ml-1">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? 'Unmute' : 'Mute'}
              className="p-1.5 rounded-full text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.09] active:scale-90 transition-all"
            >
              <AppIcon name={muted || volume === 0 ? 'mute' : 'volume'} className="w-4 h-4" />
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.02}
              value={muted ? 0 : volume}
              onChange={(e) => setVolume(Number(e.target.value))}
              aria-label="Volume"
              className="w-full wc-slider rounded-full h-1"
              style={{
                background: `linear-gradient(to right, var(--wc-accent, #f59e0b) ${volumePct}%, rgba(161, 161, 170, 0.28) ${volumePct}%)`,
              }}
            />
          </div>

          <button
            type="button"
            onClick={() => {
              setNowPlayingTab('artwork');
              setNowPlayingOpen(true);
            }}
            title="Expand Now Playing"
            aria-label="Expand Now Playing"
            className="p-2 rounded-full text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-black/[0.05] dark:hover:bg-white/[0.09] active:scale-90 transition-all"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </footer>
    </>
  );
};
