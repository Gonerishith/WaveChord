import { useEffect, useRef, useState } from 'react';

/**
 * Tracks scroll direction with hysteresis and requestAnimationFrame throttling
 * so floating Liquid Glass navigation and mini-player smoothly compact while
 * browsing downward and expand immediately on upward scroll or near top.
 */
export function useScrollDirection(resetKey: string, disabled = false): boolean {
  const [compact, setCompact] = useState(false);
  const lastYRef = useRef(0);
  const accumDownRef = useRef(0);
  const accumUpRef = useRef(0);
  const rafRef = useRef<number | null>(null);

  useEffect(() => {
    setCompact(false);
    accumDownRef.current = 0;
    accumUpRef.current = 0;
    lastYRef.current = typeof window !== 'undefined' ? window.scrollY : 0;
  }, [resetKey]);

  useEffect(() => {
    if (disabled) {
      setCompact(false);
      return;
    }

    const onScroll = () => {
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        const y = Math.max(0, window.scrollY);
        const delta = y - lastYRef.current;
        lastYRef.current = y;

        if (y < 28) {
          accumDownRef.current = 0;
          accumUpRef.current = 0;
          setCompact(false);
          return;
        }

        if (delta > 0) {
          accumDownRef.current += delta;
          accumUpRef.current = 0;
          if (accumDownRef.current >= 26 && y > 48) {
            setCompact(true);
          }
        } else if (delta < 0) {
          accumUpRef.current += Math.abs(delta);
          accumDownRef.current = 0;
          if (accumUpRef.current >= 14) {
            setCompact(false);
          }
        }
      });
    };

    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [disabled]);

  return compact;
}
