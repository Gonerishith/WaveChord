import { useEffect, useRef, useState } from 'react';

function getRootScrollTop(): number {
  if (typeof window === 'undefined') return 0;
  return Math.max(
    0,
    window.scrollY || 0,
    window.pageYOffset || 0,
    document.scrollingElement?.scrollTop || 0,
    document.documentElement?.scrollTop || 0,
    document.body?.scrollTop || 0
  );
}

function getTargetMetrics(target: EventTarget | null): { y: number; maxScroll: number } | null {
  if (
    !target ||
    target === window ||
    target === document ||
    target === document.documentElement ||
    target === document.body
  ) {
    const docEl = document.scrollingElement || document.documentElement;
    const maxScroll = Math.max(0, (docEl?.scrollHeight || 0) - window.innerHeight);
    return { y: getRootScrollTop(), maxScroll };
  }
  if (!(target instanceof HTMLElement)) {
    return null;
  }
  if (
    target.closest(
      '[role="dialog"], [aria-modal="true"], [data-ignore-dock-scroll], .wc-queue-scroll-fade, .wc-scroll-mask-y'
    )
  ) {
    return null;
  }
  // Ignore horizontal carousels or elements that are not genuinely vertically scrollable
  if (target.scrollHeight <= target.clientHeight + 24) {
    return null;
  }
  return {
    y: Math.max(0, target.scrollTop),
    maxScroll: Math.max(0, target.scrollHeight - target.clientHeight),
  };
}

/**
 * Tracks vertical scroll direction across window, document, and active vertical
 * scroll containers while ignoring horizontal carousels, nav drags, and modal sheets.
 *
 * When `paused` is true (e.g., while the mobile keyboard is open), scroll evaluation
 * is suspended without resetting the current expanded/collapsed state so it restores
 * seamlessly when `paused` returns to false.
 */
export function useScrollDirection(resetKey: string, disabled = false, paused = false): boolean {
  const [compact, setCompact] = useState(false);
  const compactRef = useRef(false);
  const lastYRef = useRef(0);
  const lastTargetRef = useRef<EventTarget | null>(null);
  const pendingTargetRef = useRef<EventTarget | null>(null);
  const accumDownRef = useRef(0);
  const accumUpRef = useRef(0);
  const lastToggleAtRef = useRef(0);
  const navDragActiveRef = useRef(false);
  const pausedRef = useRef(paused);
  const resumeCooldownUntilRef = useRef(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const horizontalSwipeRef = useRef(false);
  const rafRef = useRef<number | null>(null);

  const commitCompact = (next: boolean) => {
    if (compactRef.current === next) return;
    compactRef.current = next;
    lastToggleAtRef.current = performance.now();
    setCompact(next);
  };

  useEffect(() => {
    const wasPaused = pausedRef.current;
    pausedRef.current = paused;

    if (paused) {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      accumDownRef.current = 0;
      accumUpRef.current = 0;
    } else if (wasPaused) {
      // Ignore synthetic viewport-restore scroll events briefly while preserving exact compact state
      resumeCooldownUntilRef.current = performance.now() + 280;
      accumDownRef.current = 0;
      accumUpRef.current = 0;
      lastTargetRef.current = null;
      pendingTargetRef.current = null;
      lastYRef.current = getRootScrollTop();
    }
  }, [paused]);

  useEffect(() => {
    compactRef.current = false;
    setCompact(false);
    accumDownRef.current = 0;
    accumUpRef.current = 0;
    lastTargetRef.current = null;
    pendingTargetRef.current = null;
    lastYRef.current = getRootScrollTop();
    lastToggleAtRef.current = 0;
  }, [resetKey]);

  useEffect(() => {
    const handleExpandRequest = () => {
      compactRef.current = false;
      setCompact(false);
      accumDownRef.current = 0;
      accumUpRef.current = 0;
      lastToggleAtRef.current = performance.now();
    };
    const handleNavDragStart = () => {
      navDragActiveRef.current = true;
    };
    const handleNavDragEnd = () => {
      navDragActiveRef.current = false;
    };
    window.addEventListener('wc-dock-expand', handleExpandRequest);
    window.addEventListener('wc-nav-drag-active', handleNavDragStart);
    window.addEventListener('wc-nav-drag-end', handleNavDragEnd);
    return () => {
      window.removeEventListener('wc-dock-expand', handleExpandRequest);
      window.removeEventListener('wc-nav-drag-active', handleNavDragStart);
      window.removeEventListener('wc-nav-drag-end', handleNavDragEnd);
    };
  }, []);

  useEffect(() => {
    if (disabled) {
      compactRef.current = false;
      setCompact(false);
      return;
    }

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      touchStartRef.current = { x: t.clientX, y: t.clientY };
      horizontalSwipeRef.current = false;
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!touchStartRef.current || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = Math.abs(t.clientX - touchStartRef.current.x);
      const dy = Math.abs(t.clientY - touchStartRef.current.y);
      if (dx > 8 && dx > dy * 1.15) {
        horizontalSwipeRef.current = true;
      } else if (dy > 14 && dy > dx * 1.4) {
        horizontalSwipeRef.current = false;
      }
    };

    const onTouchEnd = () => {
      touchStartRef.current = null;
      horizontalSwipeRef.current = false;
    };

    const scheduleEvaluation = (target: EventTarget | null) => {
      if (
        pausedRef.current ||
        navDragActiveRef.current ||
        horizontalSwipeRef.current ||
        performance.now() < resumeCooldownUntilRef.current
      ) {
        return;
      }
      pendingTargetRef.current = target;
      if (rafRef.current !== null) return;

      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        if (
          pausedRef.current ||
          navDragActiveRef.current ||
          horizontalSwipeRef.current ||
          performance.now() < resumeCooldownUntilRef.current
        ) {
          return;
        }

        const activeTarget = pendingTargetRef.current;
        const metrics = getTargetMetrics(activeTarget);
        if (!metrics) return;
        const { y, maxScroll } = metrics;

        // Normalize root-level targets to window so window/document/body don't look like target switches
        const normalizedTarget =
          activeTarget === document ||
          activeTarget === document.documentElement ||
          activeTarget === document.body
            ? window
            : activeTarget;

        if (lastTargetRef.current !== normalizedTarget) {
          lastTargetRef.current = normalizedTarget;
          lastYRef.current = y;
          return;
        }

        const delta = y - lastYRef.current;
        lastYRef.current = y;

        // Ignore horizontal-only scroll events or sub-pixel noise
        if (Math.abs(delta) < 0.75) return;

        // Always restore expanded dock near top of page
        if (y < 24) {
          accumDownRef.current = 0;
          accumUpRef.current = 0;
          commitCompact(false);
          return;
        }

        // Ignore rubber-band upward bounce at the very bottom of a scroll container
        if (delta < 0 && maxScroll > 120 && y >= maxScroll - 16) {
          return;
        }

        const now = performance.now();
        const cooledDown = now - lastToggleAtRef.current >= 180;

        if (delta > 0) {
          accumDownRef.current += delta;
          accumUpRef.current = 0;
          if (cooledDown && accumDownRef.current >= 26 && y > 44) {
            commitCompact(true);
            accumDownRef.current = 0;
          }
        } else if (delta < 0) {
          accumUpRef.current += Math.abs(delta);
          accumDownRef.current = 0;
          if (cooledDown && accumUpRef.current >= 16) {
            commitCompact(false);
            accumUpRef.current = 0;
          }
        }
      });
    };

    const onWindowScroll = () => scheduleEvaluation(window);
    const onDocumentCaptureScroll = (e: Event) => {
      scheduleEvaluation(e.target);
    };

    window.addEventListener('scroll', onWindowScroll, { passive: true });
    document.addEventListener('scroll', onDocumentCaptureScroll, { passive: true, capture: true });
    window.addEventListener('touchstart', onTouchStart, { passive: true });
    window.addEventListener('touchmove', onTouchMove, { passive: true });
    window.addEventListener('touchend', onTouchEnd, { passive: true });
    window.addEventListener('touchcancel', onTouchEnd, { passive: true });

    return () => {
      window.removeEventListener('scroll', onWindowScroll);
      document.removeEventListener('scroll', onDocumentCaptureScroll, { capture: true });
      window.removeEventListener('touchstart', onTouchStart);
      window.removeEventListener('touchmove', onTouchMove);
      window.removeEventListener('touchend', onTouchEnd);
      window.removeEventListener('touchcancel', onTouchEnd);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [disabled]);

  return compact;
}
