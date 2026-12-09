import React from 'react';
import {
  Loader2,
  Maximize2,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { AppIcon } from './AppIcon';
import { Artwork } from './Artwork';
import { MarqueeTitle } from './MarqueeTitle';
import { formatTime } from './TrackRow';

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
  const progressPct = duration > 0 ? Math.min(100, Math.max(0, (currentTime / duration) * 100)) : 0;
  const volumePct = (muted ? 0 : volume) * 100;
  const loadingState = isResolvingPlayback || isBuffering;

  return (
    <>
      {/* Desktop Bottom Player */}
      <footer
        className="hidden md:grid grid-cols-12 items-center gap-4 fixed bottom-0 left-0 right-0 z-40 h-20 px-5 border-t border-zinc-900/[0.08] dark:border-white/[0.14] bg-white/68 dark:bg-[#0c0e14]/48 backdrop-blur-2xl backdrop-saturate-[185%] shadow-[0_-8px_32px_rgba(0,0,0,0.08),inset_0_1px_0_rgba(255,255,255,0.28)] dark:shadow-[0_-12px_36px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.22)] transition-colors"
        style={{
          backgroundImage:
            'radial-gradient(60% 180% at 12% 0%, rgba(var(--wc-dynamic-r), var(--wc-dynamic-g), var(--wc-dynamic-b), 0.14) 0%, transparent 65%), radial-gradient(50% 160% at 88% 100%, rgba(var(--wc-dynamic2-r), var(--wc-dynamic2-g), var(--wc-dynamic2-b), 0.1) 0%, transparent 65%)',
        }}
      >
        {/* Left: Track artwork & metadata */}
        <div className="col-span-4 flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              setNowPlayingTab('artwork');
              setNowPlayingOpen(true);
            }}
            aria-label="Open Now Playing screen"
            className="w-12 h-12 rounded-xl overflow-hidden shrink-0 hover:scale-[1.03] transition-transform"
          >
            <Artwork src={currentTrack.artwork} alt={currentTrack.title} className="w-12 h-12" rounded="rounded-xl" iconSize={18} />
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
                className="text-sm font-semibold text-zinc-900 dark:text-zinc-100"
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
            <p className="text-xs text-zinc-500 truncate mt-0.5">
              {isResolvingPlayback
                ? 'Resolving full track...'
                : isBuffering
                ? 'Buffering...'
                : currentTrack.artist}
            </p>
          </div>
          <button
            type="button"
            onClick={() => toggleLikeTrack(currentTrack)}
            aria-label={liked ? 'Remove from favorites' : 'Favorite track'}
            className={`p-2 rounded-lg transition-colors shrink-0 ${
              liked ? 'text-zinc-950 dark:text-white' : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
            }`}
          >
            <AppIcon name="favorite" filled={liked} className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setPlaylistModalTrack(currentTrack)}
            aria-label="Add to playlist"
            className="p-2 rounded-lg text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors shrink-0"
          >
            <AppIcon name="add" className="w-4 h-4" />
          </button>
        </div>

        {/* Center: Playback controls & seekable progress bar */}
        <div className="col-span-4 flex flex-col items-center gap-1.5">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={toggleShuffle}
              aria-label="Toggle shuffle"
              className={`p-1.5 rounded-lg transition-colors ${
                shuffle ? 'text-zinc-950 dark:text-white bg-black/10 dark:bg-white/10' : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              <AppIcon name="shuffle" className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={prevTrack}
              aria-label="Previous track"
              className="p-1.5 rounded-lg text-zinc-700 dark:text-zinc-200 hover:text-zinc-950 dark:hover:text-white transition-colors"
            >
              <AppIcon name="previous" className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={togglePlayPause}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              style={{ backgroundColor: 'var(--wc-accent)', color: 'var(--wc-accent-fg)' }}
              className="w-9 h-9 rounded-full flex items-center justify-center hover:scale-105 active:scale-95 transition-transform"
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
              className="p-1.5 rounded-lg text-zinc-700 dark:text-zinc-200 hover:text-zinc-950 dark:hover:text-white transition-colors"
            >
              <AppIcon name="next" className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={cycleRepeat}
              aria-label="Cycle repeat mode"
              className={`p-1.5 rounded-lg transition-colors ${
                repeatMode !== 'off'
                  ? 'text-zinc-950 dark:text-white bg-black/10 dark:bg-white/10'
                  : 'text-zinc-500 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100'
              }`}
            >
              <AppIcon name={repeatMode === 'track' ? 'repeat-one' : 'repeat'} className="w-4 h-4" />
            </button>
          </div>

          <div className="w-full max-w-md flex items-center gap-2.5">
            <span className="text-[11px] font-mono tabular-nums text-zinc-500 w-9 text-right">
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
                background: `linear-gradient(to right, var(--wc-accent, #f59e0b) ${progressPct}%, rgba(161, 161, 170, 0.3) ${progressPct}%)`,
              }}
            />
            <span className="text-[11px] font-mono tabular-nums text-zinc-500 w-9">
              {formatTime(duration)}
            </span>
          </div>
        </div>

        {/* Right: Lyrics, Queue, Volume, Fullscreen */}
        <div className="col-span-4 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => {
              setNowPlayingTab('lyrics');
              setNowPlayingOpen(true);
            }}
            title="Synced Lyrics"
            aria-label="Open synced lyrics"
            className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-900/[0.06] dark:hover:bg-white/[0.08] transition-colors"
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
            className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-900/[0.06] dark:hover:bg-white/[0.08] transition-colors"
          >
            <AppIcon name="queue" className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-2 w-28">
            <button
              type="button"
              onClick={toggleMute}
              aria-label={muted ? 'Unmute' : 'Mute'}
              className="p-1.5 text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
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
                background: `linear-gradient(to right, var(--wc-accent, #f59e0b) ${volumePct}%, rgba(161, 161, 170, 0.3) ${volumePct}%)`,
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
            className="p-2 rounded-lg text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-900/[0.06] dark:hover:bg-white/[0.08] transition-colors"
          >
            <Maximize2 className="w-4 h-4" />
          </button>
        </div>
      </footer>
    </>
  );
};
