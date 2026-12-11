import React, { useCallback, useEffect, useRef } from 'react';
import { triggerHaptic } from '../lib/haptics';
import type { Playlist } from '../types/music';

export interface PlaylistCardRect {
  top: number;
  left: number;
  width: number;
  height: number;
}

interface UsePlaylistLongPressOptions {
  playlist: Playlist;
  onTap: () => void;
  onLongPress: (playlist: Playlist, rect: PlaylistCardRect) => void;
  delayMs?: number;
  moveThresholdPx?: number;
}

/**
 * Unified long-press (~450ms) + desktop right-click + keyboard ContextMenu/Shift+F10 hook
 * for playlist cards across WaveChord.
 * - Cancels automatically when scrolling or moving finger past threshold.
 * - Suppresses accidental click navigation right after a long press fires.
 * - Suppresses browser default context menu on playlist cards.
 * - Triggers subtle haptic feedback on activation.
 */
export function usePlaylistLongPress({
  playlist,
  onTap,
  onLongPress,
  delayMs = 450,
  moveThresholdPx = 10,
}: UsePlaylistLongPressOptions) {
  const timerRef = useRef<number | null>(null);
  const startPointRef = useRef<{ x: number; y: number; pointerId: number } | null>(null);
  const longPressFiredRef = useRef(false);
  const suppressClickUntilRef = useRef(0);
  const targetElRef = useRef<HTMLElement | null>(null);

  const clearTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startPointRef.current = null;
  }, []);

  // Cancel any pending long-press if the page scrolls
  useEffect(() => {
    const onScroll = () => {
      if (timerRef.current !== null) {
        clearTimer();
      }
    };
    window.addEventListener('scroll', onScroll, { passive: true, capture: true });
    return () => {
      window.removeEventListener('scroll', onScroll, { capture: true });
      clearTimer();
    };
  }, [clearTimer]);

  const measureRect = (el: HTMLElement): PlaylistCardRect => {
    const r = el.getBoundingClientRect();
    return {
      top: r.top,
      left: r.left,
      width: r.width,
      height: r.height,
    };
  };

  const triggerMenu = useCallback(
    (el: HTMLElement) => {
      triggerHaptic('medium');
      onLongPress(playlist, measureRect(el));
    },
    [onLongPress, playlist]
  );

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      // Ignore secondary mouse buttons (handled by onContextMenu)
      if (e.pointerType === 'mouse' && e.button !== 0) return;

      clearTimer();
      longPressFiredRef.current = false;
      targetElRef.current = e.currentTarget;
      startPointRef.current = {
        x: e.clientX,
        y: e.clientY,
        pointerId: e.pointerId,
      };

      const capturedEl = e.currentTarget;
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        startPointRef.current = null;
        longPressFiredRef.current = true;
        suppressClickUntilRef.current = Date.now() + 550;
        triggerMenu(capturedEl);
      }, delayMs);
    },
    [clearTimer, delayMs, triggerMenu]
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLElement>) => {
      const start = startPointRef.current;
      if (!start || start.pointerId !== e.pointerId) return;
      const dx = Math.abs(e.clientX - start.x);
      const dy = Math.abs(e.clientY - start.y);
      if (dx > moveThresholdPx || dy > moveThresholdPx) {
        clearTimer();
      }
    },
    [clearTimer, moveThresholdPx]
  );

  const onPointerUp = useCallback(() => {
    clearTimer();
  }, [clearTimer]);

  const onPointerCancel = useCallback(() => {
    clearTimer();
  }, [clearTimer]);

  const onClick = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      if (longPressFiredRef.current || Date.now() < suppressClickUntilRef.current) {
        e.preventDefault();
        e.stopPropagation();
        longPressFiredRef.current = false;
        return;
      }
      onTap();
    },
    [onTap]
  );

  const onContextMenu = useCallback(
    (e: React.MouseEvent<HTMLElement>) => {
      e.preventDefault();
      e.stopPropagation();
      clearTimer();
      suppressClickUntilRef.current = Date.now() + 350;
      triggerMenu(e.currentTarget);
    },
    [clearTimer, triggerMenu]
  );

  const onKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLElement>) => {
      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
        e.preventDefault();
        e.stopPropagation();
        clearTimer();
        triggerMenu(e.currentTarget);
      }
    },
    [clearTimer, triggerMenu]
  );

  return {
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
    onClick,
    onContextMenu,
    onKeyDown,
  };
}
