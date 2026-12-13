import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { triggerHaptic } from '../../lib/haptics';
// Use unified getBestArtworkUrl helper for playlist reorder rows
import { getBestArtworkCandidates, getBestArtworkUrl } from '../../lib/audioMetadataExport';
import { Artwork } from '../Artwork';
import type { PlaylistSurfaceTheme } from '../../lib/playlistTheme';
import type { Playlist, Track } from '../../types/music';

interface ReorderItem {
  instanceKey: string;
  originalIndex: number;
  track: Track;
}

interface PlaylistReorderViewProps {
  playlist: Playlist;
  theme: PlaylistSurfaceTheme;
  isDark: boolean;
  onCancel: () => void;
  onSave: (orderedTracks: Track[]) => Promise<void>;
}

/**
 * Screenshot 5: Dedicated Reorder Songs Mode.
 * - Preserves playlist artwork-derived full-bleed background & Liquid Glass styling.
 * - Top editing row: X cancel | bold "Reorder songs" + playlist name | rounded Save pill.
 * - Hides large artwork and playback action row.
 * - Vertical track list with thumbnail, title + [E], artist, and crisp two-line drag handle `=` on far right.
 * - Smooth pointer/touch + mouse drag-to-reorder starting strictly from the drag handle with edge auto-scroll.
 */
export const PlaylistReorderView: React.FC<PlaylistReorderViewProps> = ({
  playlist,
  theme,
  isDark,
  onCancel,
  onSave,
}) => {
  const initialItems = useMemo<ReorderItem[]>(
    () =>
      playlist.tracks.map((track, idx) => ({
        instanceKey: `${track.id}__${idx}`,
        originalIndex: idx,
        track,
      })),
    [playlist.tracks]
  );

  const [items, setItems] = useState<ReorderItem[]>(initialItems);
  const [saving, setSaving] = useState(false);

  // Active pointer drag state
  const [draggingKey, setDraggingKey] = useState<string | null>(null);
  const [dragTranslateY, setDragTranslateY] = useState(0);

  const itemsRef = useRef<ReorderItem[]>(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);

  const rowRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const dragStateRef = useRef<{
    key: string;
    pointerId: number;
    anchorY: number;
    lastClientY: number;
    rowHeight: number;
  } | null>(null);
  const autoScrollRafRef = useRef<number | null>(null);

  // Sync if playlist ID changes
  useEffect(() => {
    setItems(initialItems);
  }, [initialItems]);

  const hasChanges = useMemo(() => {
    if (items.length !== initialItems.length) return true;
    for (let i = 0; i < items.length; i++) {
      if (items[i].originalIndex !== initialItems[i].originalIndex) return true;
    }
    return false;
  }, [items, initialItems]);

  const stopAutoScroll = useCallback(() => {
    if (autoScrollRafRef.current !== null) {
      window.cancelAnimationFrame(autoScrollRafRef.current);
      autoScrollRafRef.current = null;
    }
  }, []);

  const checkSwapAtPointer = useCallback((clientY: number) => {
    const state = dragStateRef.current;
    if (!state) return;

    const list = itemsRef.current;
    const currentIdx = list.findIndex((it) => it.instanceKey === state.key);
    if (currentIdx === -1) return;

    // Check upward swap
    if (currentIdx > 0) {
      const prevEl = rowRefs.current.get(list[currentIdx - 1].instanceKey);
      if (prevEl) {
        const rect = prevEl.getBoundingClientRect();
        const midpoint = rect.top + rect.height * 0.5;
        if (clientY < midpoint) {
          const next = [...list];
          const [moved] = next.splice(currentIdx, 1);
          next.splice(currentIdx - 1, 0, moved);
          itemsRef.current = next;
          setItems(next);
          state.anchorY -= rect.height;
          setDragTranslateY(clientY - state.anchorY);
          triggerHaptic('selection');
          return;
        }
      }
    }

    // Check downward swap
    if (currentIdx < list.length - 1) {
      const nextEl = rowRefs.current.get(list[currentIdx + 1].instanceKey);
      if (nextEl) {
        const rect = nextEl.getBoundingClientRect();
        const midpoint = rect.top + rect.height * 0.5;
        if (clientY > midpoint) {
          const next = [...list];
          const [moved] = next.splice(currentIdx, 1);
          next.splice(currentIdx + 1, 0, moved);
          itemsRef.current = next;
          setItems(next);
          state.anchorY += rect.height;
          setDragTranslateY(clientY - state.anchorY);
          triggerHaptic('selection');
        }
      }
    }
  }, []);

  const runAutoScrollLoop = useCallback(() => {
    const state = dragStateRef.current;
    if (!state) {
      autoScrollRafRef.current = null;
      return;
    }
    const vh = window.innerHeight;
    const topZone = 104;
    const bottomZone = vh - 120;
    let delta = 0;

    if (state.lastClientY < topZone) {
      const ratio = Math.min(1, (topZone - state.lastClientY) / topZone);
      delta = -Math.max(3, Math.round(ratio * 14));
    } else if (state.lastClientY > bottomZone) {
      const ratio = Math.min(1, (state.lastClientY - bottomZone) / 120);
      delta = Math.max(3, Math.round(ratio * 14));
    }

    if (delta !== 0) {
      const before = window.scrollY;
      window.scrollBy(0, delta);
      const actualDelta = window.scrollY - before;
      if (actualDelta !== 0) {
        state.anchorY -= actualDelta;
        setDragTranslateY(state.lastClientY - state.anchorY);
        checkSwapAtPointer(state.lastClientY);
      }
    }

    autoScrollRafRef.current = window.requestAnimationFrame(runAutoScrollLoop);
  }, [checkSwapAtPointer]);

  useEffect(() => {
    return () => stopAutoScroll();
  }, [stopAutoScroll]);

  // Escape exits reorder mode safely
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onCancel();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel, saving]);

  const handleDragStart = (
    e: React.PointerEvent<HTMLButtonElement>,
    itemKey: string
  ) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    e.stopPropagation();

    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore capture errors
    }

    const rowEl = rowRefs.current.get(itemKey);
    const rowHeight = rowEl ? rowEl.getBoundingClientRect().height : 68;

    dragStateRef.current = {
      key: itemKey,
      pointerId: e.pointerId,
      anchorY: e.clientY,
      lastClientY: e.clientY,
      rowHeight,
    };

    setDraggingKey(itemKey);
    setDragTranslateY(0);
    triggerHaptic('light');

    stopAutoScroll();
    autoScrollRafRef.current = window.requestAnimationFrame(runAutoScrollLoop);
  };

  const handleDragMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    e.preventDefault();
    state.lastClientY = e.clientY;
    setDragTranslateY(e.clientY - state.anchorY);
    checkSwapAtPointer(e.clientY);
  };

  const handleDragEnd = (e: React.PointerEvent<HTMLButtonElement>) => {
    const state = dragStateRef.current;
    if (!state || state.pointerId !== e.pointerId) return;
    try {
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
    dragStateRef.current = null;
    stopAutoScroll();
    setDraggingKey(null);
    setDragTranslateY(0);
  };

  const handleCommitSave = async () => {
    if (!hasChanges || saving) return;
    setSaving(true);
    triggerHaptic('selection');
    try {
      await onSave(items.map((it) => it.track));
    } finally {
      setSaving(false);
    }
  };

  const cssVars = {
    '--wc-dynamic-r': String(theme.dynamicRgb[0]),
    '--wc-dynamic-g': String(theme.dynamicRgb[1]),
    '--wc-dynamic-b': String(theme.dynamicRgb[2]),
    '--wc-dynamic2-r': String(theme.dynamicSecondaryRgb[0]),
    '--wc-dynamic2-g': String(theme.dynamicSecondaryRgb[1]),
    '--wc-dynamic2-b': String(theme.dynamicSecondaryRgb[2]),
  } as React.CSSProperties;

  return (
    <div
      className="relative min-h-screen w-full overflow-x-clip select-none"
      style={{
        ...cssVars,
        backgroundColor: theme.pageBg,
        color: theme.textPrimary,
      }}
    >
      {/* Seamless artwork-derived backdrop matching the playlist page */}
      <div
        aria-hidden="true"
        className="fixed inset-0 md:left-64 pointer-events-none z-0"
        style={{ backgroundImage: theme.backdropGradient }}
      />
      <div
        aria-hidden="true"
        className="fixed inset-0 md:left-64 pointer-events-none z-0"
        style={{ backgroundImage: theme.heroGlowGradient }}
      />

      {/* Sticky Top Editing Row (Screenshot 5) */}
      <header
        className="sticky top-0 z-30 backdrop-blur-xl transition-colors"
        style={{
          paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)',
          backgroundImage: theme.topFadeGradient,
          borderBottom: `1px solid ${theme.dividerColor}`,
        }}
      >
        <div className="w-full max-w-[760px] mx-auto px-4 sm:px-6 pb-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3.5 min-w-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('selection');
                onCancel();
              }}
              aria-label="Cancel reordering"
              className="w-10 h-10 -ml-1.5 rounded-full flex items-center justify-center shrink-0 hover:bg-black/10 dark:hover:bg-white/10 active:scale-95 transition-all"
              style={{ color: theme.textPrimary }}
            >
              <X className="w-[22px] h-[22px] stroke-[2]" />
            </button>

            <div className="min-w-0">
              <h1
                className="font-display text-[19px] sm:text-[20px] font-bold tracking-[-0.02em] leading-tight truncate"
                style={{ color: theme.textPrimary }}
              >
                Reorder songs
              </h1>
              <p
                className="text-[13px] truncate mt-0.5"
                style={{ color: theme.textSecondary }}
              >
                {playlist.name}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={!hasChanges || saving}
            onClick={() => void handleCommitSave()}
            className={`h-9 px-5 rounded-full text-[14px] font-semibold shrink-0 transition-all active:scale-95 ${
              hasChanges
                ? isDark
                  ? 'bg-white text-zinc-950 shadow-md'
                  : 'bg-zinc-950 text-white shadow-md'
                : 'wc-floating-glass-btn wc-liquid-rim opacity-55 cursor-not-allowed'
            }`}
            style={!hasChanges ? { color: theme.textSecondary } : undefined}
          >
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </header>

      {/* Vertical Reorderable Track List */}
      <div className="relative z-10 w-full max-w-[760px] mx-auto px-4 sm:px-6 pt-2 pb-16">
        {items.map((item, idx) => {
          const isDragging = draggingKey === item.instanceKey;
          return (
            <div
              key={item.instanceKey}
              ref={(el) => {
                if (el) rowRefs.current.set(item.instanceKey, el);
                else rowRefs.current.delete(item.instanceKey);
              }}
              style={{
                transform: isDragging
                  ? `translate3d(0, ${dragTranslateY}px, 0) scale(1.015)`
                  : 'translate3d(0, 0, 0)',
                transition: isDragging
                  ? 'box-shadow 140ms ease, background-color 140ms ease'
                  : 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)',
                zIndex: isDragging ? 30 : 1,
              }}
              className={`relative flex items-center gap-3.5 py-2.5 rounded-2xl ${
                isDragging
                  ? isDark
                    ? 'bg-white/[0.14] backdrop-blur-xl shadow-[0_18px_40px_-10px_rgba(0,0,0,0.65)] px-2.5 -mx-2.5 ring-1 ring-white/25'
                    : 'bg-white/80 backdrop-blur-xl shadow-[0_18px_36px_-10px_rgba(15,23,42,0.22)] px-2.5 -mx-2.5 ring-1 ring-black/10'
                  : ''
              }`}
            >
              <Artwork
                src={getBestArtworkUrl(item.track)}
                fallbackUrls={getBestArtworkCandidates(item.track)}
                alt={item.track.title}
                className="w-[50px] h-[50px] shrink-0"
                rounded="rounded-[10px]"
                iconSize={20}
              />

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  {item.track.isExplicit && (
                    <span
                      className="inline-flex items-center justify-center w-[15px] h-[15px] rounded-[3px] text-[9.5px] font-bold leading-none shrink-0"
                      style={{
                        backgroundColor: isDark
                          ? 'rgba(255,255,255,0.68)'
                          : 'rgba(17,17,22,0.68)',
                        color: isDark ? '#121216' : '#FFFFFF',
                      }}
                      aria-label="Explicit"
                    >
                      E
                    </span>
                  )}
                  <p
                    className="text-[15px] font-semibold leading-snug truncate"
                    style={{ color: theme.textPrimary }}
                  >
                    {item.track.title}
                  </p>
                </div>
                <p
                  className="text-[13px] truncate mt-0.5"
                  style={{ color: theme.textSecondary }}
                >
                  {item.track.artist}
                </p>
              </div>

              {/* Clean two-line horizontal drag handle `=` matching Screenshot 5 */}
              <button
                type="button"
                aria-label={`Drag to reorder ${item.track.title}`}
                onPointerDown={(e) => handleDragStart(e, item.instanceKey)}
                onPointerMove={handleDragMove}
                onPointerUp={handleDragEnd}
                onPointerCancel={handleDragEnd}
                className="w-11 h-11 -mr-1.5 flex items-center justify-center shrink-0 touch-none cursor-grab active:cursor-grabbing rounded-xl hover:bg-black/[0.06] dark:hover:bg-white/[0.08]"
                style={{ color: theme.textSecondary }}
              >
                <svg
                  viewBox="0 0 20 20"
                  className="w-[20px] h-[20px]"
                  fill="none"
                  aria-hidden="true"
                >
                  <line
                    x1="3.5"
                    y1="7.5"
                    x2="16.5"
                    y2="7.5"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                  />
                  <line
                    x1="3.5"
                    y1="12.5"
                    x2="16.5"
                    y2="12.5"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                  />
                </svg>
              </button>

              {/* Hairline divider starting after artwork */}
              {!isDragging && idx < items.length - 1 && (
                <div
                  aria-hidden="true"
                  className="absolute bottom-0 left-[64px] right-0 h-px pointer-events-none"
                  style={{ backgroundColor: theme.dividerColor }}
                />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
