import React, { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ExternalLink, Film, Loader2 } from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { computeAtmosphericPalette } from '../lib/blending';
import { AppIcon } from './AppIcon';
import { AtmosphericBackdrop } from './AtmosphericBackdrop';
import { MarqueeTitle } from './MarqueeTitle';
import { YouTubePlayerSurface } from './YouTubePlayerSurface';

/**
 * Dedicated full-screen Official Video screen.
 * Completely separate from the audio-first Now Playing player so album artwork
 * is never replaced by an embedded video iframe and no floating video window appears.
 */
export const OfficialVideoModal: React.FC = () => {
  const {
    currentTrack,
    resolvedSource,
    activePlaybackEngine,
    officialVideoModal,
    closeOfficialVideoScreen,
    dynamicPalette,
    preferences,
    volume,
    muted,
    playbackSpeed,
    registerYouTubeController,
    handleYouTubeState,
    handleYouTubeBuffering,
    handleYouTubeTime,
    handleYouTubeEnded,
    handleYouTubeError,
  } = useWaveChord();

  const [videoBuffering, setVideoBuffering] = useState(true);
  const [videoError, setVideoError] = useState<string | null>(null);

  const backgroundVideoId =
    !officialVideoModal && activePlaybackEngine === 'youtube' && currentTrack
      ? resolvedSource?.sourceId === 'youtube_iframe' &&
        resolvedSource.trackId === currentTrack.id &&
        resolvedSource.playbackRef
        ? resolvedSource.playbackRef
        : !currentTrack.playbackRef?.startsWith('/api/sources/stream-proxy') &&
            !currentTrack.playbackRef?.startsWith('http')
          ? currentTrack.videoId || currentTrack.playbackRef
          : null
      : null;

  useEffect(() => {
    if (!officialVideoModal) return;
    setVideoBuffering(true);
    setVideoError(null);
  }, [officialVideoModal?.videoId]);

  useEffect(() => {
    if (!officialVideoModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        closeOfficialVideoScreen();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [officialVideoModal, closeOfficialVideoScreen]);

  const atmosphere = useMemo(
    () => computeAtmosphericPalette(dynamicPalette.rgb, dynamicPalette.secondaryRgb),
    [dynamicPalette]
  );

  return (
    <>
      {/* Hidden audio-backing YouTube surface when playing a YouTube Music track in artwork-first audio mode */}
      {backgroundVideoId && (
        <div
          aria-hidden="true"
          className="fixed -left-[9999px] top-0 w-[240px] h-[135px] opacity-0 pointer-events-none overflow-hidden"
        >
          <YouTubePlayerSurface
            videoId={backgroundVideoId}
            volume={muted ? 0 : volume}
            playbackSpeed={playbackSpeed}
            onReady={registerYouTubeController}
            onStateChange={handleYouTubeState}
            onBufferingChange={handleYouTubeBuffering}
            onTimeUpdate={handleYouTubeTime}
            onEnded={handleYouTubeEnded}
            onError={handleYouTubeError}
          />
        </div>
      )}

      <AnimatePresence>
        {officialVideoModal && (
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 20 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="fixed inset-0 z-[70] h-[100dvh] flex flex-col overflow-hidden text-white"
            style={{ backgroundColor: atmosphere.deep }}
          >
            <AtmosphericBackdrop
              artwork={officialVideoModal.artwork || '/pwa-512x512.png'}
              atmosphere={atmosphere}
              variant="now-playing"
              reduceMotion={preferences.reduceMotion}
            />

            {/* Top Navigation Bar */}
            <header className="relative z-10 flex items-center justify-between gap-3 px-4 sm:px-8 pt-4 pb-3 shrink-0">
              <button
                type="button"
                onClick={closeOfficialVideoScreen}
                className="inline-flex items-center gap-2 rounded-full wc-glass-control px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-white/20 transition-colors shrink-0"
              >
                <AppIcon name="back" className="w-4 h-4" />
                <span>Back to Music Player</span>
              </button>

              <div className="inline-flex items-center gap-1.5 rounded-full wc-glass-surface px-3 py-1.5 text-[11px] font-medium text-white/85 shrink-0">
                <Film className="w-3.5 h-3.5" />
                <span>Official Video</span>
              </div>
            </header>

            {/* Centered Cinema Video Player */}
            <div className="relative z-10 flex-1 min-h-0 flex flex-col items-center justify-center px-4 sm:px-8 pb-8 pb-safe">
              <div className="w-full max-w-4xl flex flex-col gap-5">
                <div className="relative w-full aspect-video rounded-2xl sm:rounded-3xl overflow-hidden bg-black shadow-2xl shadow-black/70 border border-white/15">
                  {videoError ? (
                    <div className="absolute inset-0 flex flex-col items-center justify-center p-6 text-center gap-3 bg-black/80">
                      <p className="text-sm font-medium text-white/90">{videoError}</p>
                      <a
                        href={`https://www.youtube.com/watch?v=${encodeURIComponent(officialVideoModal.videoId)}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-2 rounded-full bg-white/15 hover:bg-white/25 px-4 py-2 text-xs font-semibold text-white transition-colors"
                      >
                        <span>Watch on YouTube</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                    </div>
                  ) : (
                    <>
                      <YouTubePlayerSurface
                        videoId={officialVideoModal.videoId}
                        volume={muted ? 0 : volume}
                        playbackSpeed={playbackSpeed}
                        onReady={registerYouTubeController}
                        onStateChange={handleYouTubeState}
                        onBufferingChange={(b) => {
                          setVideoBuffering(b);
                          handleYouTubeBuffering(b);
                        }}
                        onTimeUpdate={handleYouTubeTime}
                        onEnded={handleYouTubeEnded}
                        onError={(msg) => {
                          setVideoError(msg);
                          handleYouTubeError(msg);
                        }}
                      />
                      {videoBuffering && (
                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/40">
                          <Loader2 className="w-8 h-8 animate-spin text-white/85" />
                        </div>
                      )}
                    </>
                  )}
                </div>

                {/* Track Identity below Video */}
                <div className="flex items-center justify-between gap-4 px-1">
                  <div className="min-w-0 flex-1">
                    <MarqueeTitle
                      title={officialVideoModal.title}
                      trackKey={`video_${officialVideoModal.videoId}`}
                      className="font-display text-lg sm:text-xl font-bold text-white"
                      reduceMotion={preferences.reduceMotion}
                      enableMarquee={false}
                    />
                    <p className="text-xs sm:text-sm text-white/70 truncate mt-0.5">
                      {officialVideoModal.artist}
                    </p>
                  </div>

                  <a
                    href={`https://www.youtube.com/watch?v=${encodeURIComponent(officialVideoModal.videoId)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-full wc-glass-control px-3.5 py-2 text-xs font-medium text-white/90 hover:text-white shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span className="hidden sm:inline">YouTube</span>
                  </a>
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
};

