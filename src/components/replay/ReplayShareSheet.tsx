import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Download, Loader2, RefreshCw, Share } from 'lucide-react';
import { triggerHaptic } from '../../lib/haptics';
import type { ReplayMetricsSummary } from '../../lib/replayStats';
import {
  renderReplayPoster,
  saveReplayPoster,
  shareReplayPoster,
  type RenderedReplayPoster,
  type ReplayStorySlideId,
} from '../../lib/replayPosterExport';

interface ReplayShareSheetProps {
  slideId: ReplayStorySlideId;
  metrics: ReplayMetricsSummary;
  artistArtworkResolver: (artistName: string, fallback?: string) => string | undefined;
  reduceMotion: boolean;
  onClose: () => void;
  onToast: (message: string, type?: 'info' | 'success' | 'error') => void;
}

export const ReplayShareSheet: React.FC<ReplayShareSheetProps> = ({
  slideId,
  metrics,
  artistArtworkResolver,
  reduceMotion,
  onClose,
  onToast,
}) => {
  const [poster, setPoster] = useState<RenderedReplayPoster | null>(null);
  const [isRendering, setIsRendering] = useState(true);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isSharing, setIsSharing] = useState(false);

  const requestSeqRef = useRef(0);
  const activePosterUrlRef = useRef<string | null>(null);
  const dragStartYRef = useRef<number | null>(null);

  const generatePreview = useCallback(async () => {
    const seq = ++requestSeqRef.current;
    const controller = new AbortController();

    setIsRendering(true);
    setRenderError(null);

    try {
      const nextPoster = await renderReplayPoster({
        slideId,
        metrics,
        artistArtworkResolver,
        signal: controller.signal,
      });

      if (seq !== requestSeqRef.current) {
        URL.revokeObjectURL(nextPoster.previewUrl);
        return;
      }

      if (activePosterUrlRef.current && activePosterUrlRef.current !== nextPoster.previewUrl) {
        URL.revokeObjectURL(activePosterUrlRef.current);
      }
      activePosterUrlRef.current = nextPoster.previewUrl;
      setPoster(nextPoster);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (seq !== requestSeqRef.current) return;
      setRenderError(err instanceof Error ? err.message : 'Unable to generate poster preview.');
    } finally {
      if (seq === requestSeqRef.current) {
        setIsRendering(false);
      }
    }
  }, [slideId, metrics, artistArtworkResolver]);

  useEffect(() => {
    const controller = new AbortController();
    const seq = ++requestSeqRef.current;

    setIsRendering(true);
    setRenderError(null);
    setPoster(null);

    renderReplayPoster({
      slideId,
      metrics,
      artistArtworkResolver,
      signal: controller.signal,
    })
      .then((nextPoster) => {
        if (controller.signal.aborted || seq !== requestSeqRef.current) {
          URL.revokeObjectURL(nextPoster.previewUrl);
          return;
        }
        if (activePosterUrlRef.current && activePosterUrlRef.current !== nextPoster.previewUrl) {
          URL.revokeObjectURL(activePosterUrlRef.current);
        }
        activePosterUrlRef.current = nextPoster.previewUrl;
        setPoster(nextPoster);
        setIsRendering(false);
      })
      .catch((err) => {
        if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
          return;
        }
        if (seq !== requestSeqRef.current) return;
        setRenderError(err instanceof Error ? err.message : 'Unable to render poster preview.');
        setIsRendering(false);
      });

    return () => {
      controller.abort();
      if (activePosterUrlRef.current) {
        URL.revokeObjectURL(activePosterUrlRef.current);
        activePosterUrlRef.current = null;
      }
    };
  }, [slideId, metrics, artistArtworkResolver]);

  const handleSave = async () => {
    if (!poster || isSaving || isSharing || isRendering) return;
    triggerHaptic('selection');
    setIsSaving(true);
    try {
      const res = await saveReplayPoster(poster);
      if (res.status === 'saved_gallery') {
        onToast('Saved to Photos', 'success');
      } else {
        onToast('Replay poster saved as PNG', 'success');
      }
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Unable to save Replay poster.',
        'error'
      );
    } finally {
      setIsSaving(false);
    }
  };

  const handleShare = async () => {
    if (!poster || isSaving || isSharing || isRendering) return;
    triggerHaptic('selection');
    setIsSharing(true);
    try {
      const res = await shareReplayPoster(poster, metrics);
      if (res.status === 'downloaded') {
        onToast('PNG downloaded to share anywhere', 'success');
      }
    } catch (err) {
      onToast(
        err instanceof Error ? err.message : 'Unable to share Replay poster.',
        'error'
      );
    } finally {
      setIsSharing(false);
    }
  };

  return (
    <div
      data-story-control="true"
      onPointerDown={(e) => e.stopPropagation()}
      onPointerUp={(e) => e.stopPropagation()}
      onPointerMove={(e) => e.stopPropagation()}
      className="fixed inset-0 z-[100] flex items-end md:items-center justify-center"
      role="dialog"
      aria-modal="true"
      aria-labelledby="wc-replay-share-title"
    >
      {/* Dimmed backdrop keeping the paused Replay Story subtly visible behind the sheet */}
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: reduceMotion ? 0.08 : 0.2 }}
        onClick={onClose}
        className="absolute inset-0 bg-black/48 backdrop-blur-[2px]"
      />

      {/* Slide-Up White Share Poster Sheet matching reference layout */}
      <motion.div
        initial={reduceMotion ? { opacity: 0 } : { y: '100%' }}
        animate={reduceMotion ? { opacity: 1 } : { y: 0 }}
        exit={reduceMotion ? { opacity: 0 } : { y: '100%' }}
        transition={
          reduceMotion
            ? { duration: 0.1 }
            : { type: 'spring', stiffness: 360, damping: 36, mass: 0.9 }
        }
        onTouchStart={(e) => {
          dragStartYRef.current = e.touches[0]?.clientY ?? null;
        }}
        onTouchEnd={(e) => {
          const startY = dragStartYRef.current;
          dragStartYRef.current = null;
          if (startY === null) return;
          const endY = e.changedTouches[0]?.clientY ?? startY;
          if (endY - startY > 75) {
            onClose();
          }
        }}
        className="relative z-10 w-full md:max-w-[440px] bg-white text-zinc-950 rounded-t-[32px] md:rounded-[32px] shadow-[0_-18px_60px_rgba(0,0,0,0.45)] flex flex-col px-6 pt-3 overflow-hidden"
        style={{
          maxHeight: 'calc(100dvh - max(env(safe-area-inset-top, 0px), 16px) - 24px)',
          paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 20px)',
        }}
      >
        {/* Drag Handle */}
        <button
          type="button"
          onClick={onClose}
          aria-label="Close Share sheet"
          className="mx-auto mb-4 py-1 px-6 cursor-pointer group"
        >
          <span className="block w-10 h-1 rounded-full bg-zinc-400/75 group-hover:bg-zinc-500 transition-colors" />
        </button>

        {/* Sheet Header */}
        <div className="space-y-1 shrink-0">
          <h3
            id="wc-replay-share-title"
            className="text-[26px] font-extrabold tracking-[-0.025em] leading-tight text-zinc-950"
            style={{ fontFamily: '"Figtree", "Plus Jakarta Sans", sans-serif' }}
          >
            Share my Replay
          </h3>
          <p className="text-[14.5px] leading-snug text-zinc-500 font-normal">
            A polished card with your main listening highlights.
          </p>
        </div>

        {/* Centered Vertical 9:16 Poster Preview (exact PNG output of renderReplayPoster) */}
        <div className="my-5 flex-1 min-h-0 flex items-center justify-center">
          <div
            className="relative w-auto h-[min(42dvh,350px)] sm:h-[360px] aspect-[9/16] rounded-[18px] overflow-hidden shadow-[0_14px_38px_rgba(0,0,0,0.2)] ring-1 ring-black/[0.06] bg-zinc-900 flex items-center justify-center"
          >
            {isRendering && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-2.5 bg-zinc-900/90 text-white/80">
                <Loader2 className="w-6 h-6 animate-spin" />
                <span className="text-[11px] font-medium tracking-wide">Rendering poster…</span>
              </div>
            )}

            {renderError && !isRendering && (
              <div className="px-4 text-center space-y-3 text-white">
                <p className="text-xs text-white/75">{renderError}</p>
                <button
                  type="button"
                  onClick={generatePreview}
                  className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1.5 text-xs font-semibold text-white hover:bg-white/25"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  Retry
                </button>
              </div>
            )}

            {poster && !renderError && (
              <img
                src={poster.previewUrl}
                alt={`WaveChord Replay ${metrics.rangeSubtitle} poster preview`}
                className="w-full h-full object-cover select-none"
                draggable={false}
              />
            )}
          </div>
        </div>

        {/* Bottom Primary Actions: Left Save (light pill) | Right Share (solid black pill) */}
        <div className="grid grid-cols-2 gap-3 shrink-0 pt-1">
          <button
            type="button"
            disabled={!poster || isRendering || isSaving || isSharing}
            onClick={handleSave}
            className="h-[52px] rounded-2xl bg-[#f1f2f4] hover:bg-[#e6e8ec] active:scale-[0.98] disabled:opacity-50 text-zinc-950 font-bold text-[15.5px] flex items-center justify-center gap-2.5 transition-all cursor-pointer"
          >
            {isSaving ? (
              <Loader2 className="w-5 h-5 animate-spin text-zinc-900" />
            ) : (
              <Download className="w-[19px] h-[19px] stroke-[2.2]" />
            )}
            <span>Save</span>
          </button>

          <button
            type="button"
            disabled={!poster || isRendering || isSaving || isSharing}
            onClick={handleShare}
            className="h-[52px] rounded-2xl bg-black hover:bg-zinc-900 active:scale-[0.98] disabled:opacity-50 text-white font-bold text-[15.5px] flex items-center justify-center gap-2.5 transition-all shadow-[0_6px_18px_rgba(0,0,0,0.18)] cursor-pointer"
          >
            {isSharing ? (
              <Loader2 className="w-5 h-5 animate-spin text-white" />
            ) : (
              <Share className="w-[19px] h-[19px] stroke-[2.2]" />
            )}
            <span>Share</span>
          </button>
        </div>
      </motion.div>
    </div>
  );
};
