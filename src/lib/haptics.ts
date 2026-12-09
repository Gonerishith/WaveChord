/**
 * Subtle native haptic feedback & OS reduced-motion helper for mobile touch interactions.
 */

export type HapticStyle = 'selection' | 'light' | 'medium';

const HAPTIC_PATTERNS: Record<HapticStyle, number> = {
  selection: 6,
  light: 10,
  medium: 16,
};

export function triggerHaptic(style: HapticStyle = 'light'): void {
  if (typeof navigator === 'undefined' || typeof navigator.vibrate !== 'function') {
    return;
  }
  try {
    navigator.vibrate(HAPTIC_PATTERNS[style]);
  } catch {
    // Ignore unsupported or blocked vibration calls
  }
}

export function prefersSystemReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
