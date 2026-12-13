import { useEffect, useState } from 'react';

interface CapacitorPluginListenerHandle {
  remove: () => void | Promise<void>;
}

interface CapacitorKeyboardPlugin {
  addListener?: (
    eventName: 'keyboardWillShow' | 'keyboardDidShow' | 'keyboardWillHide' | 'keyboardDidHide',
    listenerFunc: (info?: { keyboardHeight?: number }) => void
  ) => CapacitorPluginListenerHandle | Promise<CapacitorPluginListenerHandle>;
}

interface VirtualKeyboardLike extends EventTarget {
  boundingRect?: DOMRectReadOnly;
}

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'color',
  'file',
  'hidden',
  'image',
  'radio',
  'range',
  'reset',
  'submit',
]);

/**
 * Returns true if the target element accepts text entry and can summon
 * a software keyboard on mobile devices.
 */
export function isEditableTextElement(target: EventTarget | null): boolean {
  if (!target || !(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target.tagName === 'TEXTAREA') {
    return !(target as HTMLTextAreaElement).readOnly && !(target as HTMLTextAreaElement).disabled;
  }
  if (target.tagName === 'INPUT') {
    const input = target as HTMLInputElement;
    if (input.readOnly || input.disabled) return false;
    const type = (input.type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(type);
  }
  return false;
}

function isMobileDockViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth < 768;
}

function isCoarsePointerDevice(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(pointer: coarse)').matches;
}

/**
 * Globally detects mobile software keyboard visibility without relying
 * solely on input focus or fixed pixel screen heights.
 *
 * Detection layers:
 * 1. Native Android/Capacitor/Cordova keyboard events & Chromium VirtualKeyboard API.
 * 2. VisualViewport height delta against an orientation-aware baseline viewport height
 *    (handles both iOS overlay mode and Android WebView adjustResize mode).
 * 3. Conservative tap-initiated focus fallback strictly for coarse-pointer WebViews
 *    configured with adjustPan/adjustNothing where VisualViewport does not shrink.
 */
export function useKeyboardOpen(): boolean {
  const [keyboardOpen, setKeyboardOpen] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    let disposed = false;
    let isOpen = false;
    let nativeOpen: boolean | null = null;
    let virtualKbOpen: boolean | null = null;
    let vvOpen = false;
    let fallbackOpen = false;

    let nativeAuthority = false;
    let vvAuthority = false;

    let lastWidth = window.innerWidth;
    let baselineHeight = Math.max(window.innerHeight, window.visualViewport?.height ?? 0);
    let lastEditableFocusAt = 0;
    let lastUserTapOnEditableAt = 0;

    let closeTimer: number | null = null;
    let fallbackOpenTimer: number | null = null;
    let fallbackBlurTimer: number | null = null;
    let baselineSettleTimer: number | null = null;

    const clearTimer = (id: number | null) => {
      if (id !== null) window.clearTimeout(id);
    };

    const applyOpenState = (next: boolean, immediate = false) => {
      if (disposed) return;
      const effectiveNext = isMobileDockViewport() ? next : false;

      if (effectiveNext) {
        clearTimer(closeTimer);
        closeTimer = null;
        if (!isOpen) {
          isOpen = true;
          setKeyboardOpen(true);
        }
        return;
      }

      if (!isOpen) return;

      if (immediate) {
        clearTimer(closeTimer);
        closeTimer = null;
        isOpen = false;
        setKeyboardOpen(false);
        return;
      }

      // Brief debounce on close prevents flickering when switching focus directly between two fields
      if (closeTimer === null) {
        closeTimer = window.setTimeout(() => {
          closeTimer = null;
          if (disposed) return;
          const stillOpen = computeCombinedOpen();
          if (!stillOpen && isOpen) {
            isOpen = false;
            setKeyboardOpen(false);
          }
        }, 90);
      }
    };

    const computeCombinedOpen = (): boolean => {
      if (!isMobileDockViewport()) return false;
      if (nativeAuthority && nativeOpen !== null) {
        return nativeOpen;
      }
      if (virtualKbOpen === true) {
        return true;
      }
      if (vvOpen) {
        return true;
      }
      if (!nativeAuthority && !vvAuthority && fallbackOpen) {
        return true;
      }
      return false;
    };

    const syncState = (immediateClose = false) => {
      applyOpenState(computeCombinedOpen(), immediateClose);
    };

    const evaluateVisualViewport = () => {
      if (disposed) return;

      const innerW = window.innerWidth;
      const innerH = window.innerHeight;
      const vv = window.visualViewport;
      const vvH = vv ? vv.height : innerH;

      // Orientation change or responsive viewport width change resets baseline height cleanly
      if (Math.abs(innerW - lastWidth) > 40) {
        lastWidth = innerW;
        baselineHeight = Math.max(innerH, vvH);
        vvOpen = false;
        fallbackOpen = false;
        syncState(true);
        return;
      }

      if (!isMobileDockViewport()) {
        baselineHeight = Math.max(innerH, vvH);
        vvOpen = false;
        fallbackOpen = false;
        syncState(true);
        return;
      }

      const activeEditable = isEditableTextElement(document.activeElement);
      const recentlyFocused = performance.now() - lastEditableFocusAt < 500;
      const layoutGap = Math.max(0, innerH - vvH);

      // Update baseline upward whenever viewport expands (e.g., browser URL bar hides)
      if (!activeEditable && layoutGap < 24) {
        if (Math.max(innerH, vvH) > baselineHeight) {
          baselineHeight = Math.max(innerH, vvH);
        } else if (Math.abs(innerH - baselineHeight) > 36 && !vvOpen) {
          // If a preview window was manually resized shorter while unfocused, adopt new baseline after settle
          clearTimer(baselineSettleTimer);
          baselineSettleTimer = window.setTimeout(() => {
            baselineSettleTimer = null;
            if (!isEditableTextElement(document.activeElement)) {
              const latestVvH = window.visualViewport?.height ?? window.innerHeight;
              if (Math.abs(window.innerHeight - latestVvH) < 24) {
                baselineHeight = Math.max(window.innerHeight, latestVvH);
              }
            }
          }, 380);
        }
      } else if (Math.max(innerH, vvH) > baselineHeight) {
        baselineHeight = Math.max(innerH, vvH);
      }

      const baselineGap = Math.max(0, baselineHeight - vvH);
      const openThreshold = Math.max(110, baselineHeight * 0.15);
      const closeThreshold = Math.max(68, baselineHeight * 0.09);

      // Case 1: VisualViewport shrunk independently of layout viewport (iOS Safari / Chrome overlay)
      const visualOverlayOpen = layoutGap >= openThreshold;
      // Case 2: Layout viewport & VisualViewport shrunk together (Android Chrome / WebView adjustResize)
      const adjustResizeOpen =
        baselineGap >= openThreshold && (activeEditable || recentlyFocused || vvOpen);

      if (visualOverlayOpen || adjustResizeOpen) {
        vvAuthority = true;
        vvOpen = true;
        fallbackOpen = false;
        clearTimer(fallbackOpenTimer);
        fallbackOpenTimer = null;
        syncState();
      } else if (layoutGap <= closeThreshold && baselineGap <= closeThreshold) {
        if (vvOpen) {
          vvOpen = false;
          // If VisualViewport confirms keyboard closed, clear any stale focus fallback immediately
          fallbackOpen = false;
        }
        syncState();
      }
    };

    // --- Layer 1: Native Android / Capacitor / Cordova / VirtualKeyboard API ---
    const handleNativeShow = () => {
      nativeAuthority = true;
      nativeOpen = true;
      fallbackOpen = false;
      clearTimer(fallbackOpenTimer);
      fallbackOpenTimer = null;
      syncState();
    };

    const handleNativeHide = () => {
      nativeAuthority = true;
      nativeOpen = false;
      vvOpen = false;
      fallbackOpen = false;
      syncState();
    };

    const capacitorHandles: CapacitorPluginListenerHandle[] = [];
    const capKeyboard = (
      window as Window & { Capacitor?: { Plugins?: { Keyboard?: CapacitorKeyboardPlugin } } }
    ).Capacitor?.Plugins?.Keyboard;

    if (capKeyboard?.addListener) {
      const registerNative = (
        event: 'keyboardWillShow' | 'keyboardDidShow' | 'keyboardWillHide' | 'keyboardDidHide',
        handler: () => void
      ) => {
        try {
          const maybePromise = capKeyboard.addListener?.(event, handler);
          if (maybePromise && typeof (maybePromise as Promise<CapacitorPluginListenerHandle>).then === 'function') {
            (maybePromise as Promise<CapacitorPluginListenerHandle>)
              .then((handle) => {
                if (disposed) {
                  handle?.remove?.();
                } else if (handle) {
                  capacitorHandles.push(handle);
                }
              })
              .catch(() => {});
          } else if (maybePromise) {
            capacitorHandles.push(maybePromise as CapacitorPluginListenerHandle);
          }
        } catch {
          // Ignore unavailable native plugin
        }
      };

      registerNative('keyboardWillShow', handleNativeShow);
      registerNative('keyboardDidShow', handleNativeShow);
      registerNative('keyboardWillHide', handleNativeHide);
      registerNative('keyboardDidHide', handleNativeHide);
    }

    const nativeShowEvents = ['keyboardWillShow', 'keyboardDidShow', 'wc-keyboard-show'] as const;
    const nativeHideEvents = ['keyboardWillHide', 'keyboardDidHide', 'wc-keyboard-hide'] as const;
    nativeShowEvents.forEach((evt) => window.addEventListener(evt, handleNativeShow));
    nativeHideEvents.forEach((evt) => window.addEventListener(evt, handleNativeHide));

    const virtualKeyboard = (
      navigator as Navigator & { virtualKeyboard?: VirtualKeyboardLike }
    ).virtualKeyboard;

    const handleVirtualKeyboardGeometry = () => {
      const rect = virtualKeyboard?.boundingRect;
      if (!rect) return;
      virtualKbOpen = rect.height > 80;
      if (virtualKbOpen) {
        vvAuthority = true;
        fallbackOpen = false;
      }
      syncState();
    };

    if (virtualKeyboard?.addEventListener) {
      virtualKeyboard.addEventListener('geometrychange', handleVirtualKeyboardGeometry);
    }

    // --- Layer 2: VisualViewport & Window Resize ---
    const vv = window.visualViewport;
    if (vv) {
      vv.addEventListener('resize', evaluateVisualViewport);
      vv.addEventListener('scroll', evaluateVisualViewport);
    }
    window.addEventListener('resize', evaluateVisualViewport, { passive: true });
    window.addEventListener('orientationchange', evaluateVisualViewport, { passive: true });

    // --- Layer 3: Corroborating Focus / Tap-Initiated AdjustPan Fallback ---
    const handlePointerDown = (e: Event) => {
      if (isEditableTextElement(e.target)) {
        lastUserTapOnEditableAt = performance.now();
      }
    };

    const handleFocusIn = (e: FocusEvent) => {
      if (!isEditableTextElement(e.target)) return;
      lastEditableFocusAt = performance.now();
      clearTimer(fallbackBlurTimer);
      fallbackBlurTimer = null;

      evaluateVisualViewport();

      // Only engage conservative fallback if neither native events nor VisualViewport have reported
      // keyboard resizes yet AND the focus was triggered by an explicit touch/pointer tap (not autoFocus).
      if (
        !nativeAuthority &&
        !vvAuthority &&
        isMobileDockViewport() &&
        isCoarsePointerDevice() &&
        performance.now() - lastUserTapOnEditableAt < 750
      ) {
        clearTimer(fallbackOpenTimer);
        fallbackOpenTimer = window.setTimeout(() => {
          fallbackOpenTimer = null;
          if (disposed || nativeAuthority || vvAuthority) return;
          if (isEditableTextElement(document.activeElement) && isMobileDockViewport()) {
            fallbackOpen = true;
            syncState();
          }
        }, 180);
      }
    };

    const handleFocusOut = () => {
      clearTimer(fallbackOpenTimer);
      fallbackOpenTimer = null;
      clearTimer(fallbackBlurTimer);
      fallbackBlurTimer = window.setTimeout(() => {
        fallbackBlurTimer = null;
        if (disposed) return;
        if (!isEditableTextElement(document.activeElement)) {
          fallbackOpen = false;
          evaluateVisualViewport();
          syncState();
        }
      }, 130);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && fallbackOpen) {
        fallbackOpen = false;
        syncState();
      }
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        nativeOpen = false;
        virtualKbOpen = false;
        vvOpen = false;
        fallbackOpen = false;
        syncState(true);
      } else {
        evaluateVisualViewport();
      }
    };

    document.addEventListener('pointerdown', handlePointerDown, { capture: true, passive: true });
    document.addEventListener('touchstart', handlePointerDown, { capture: true, passive: true });
    document.addEventListener('focusin', handleFocusIn, true);
    document.addEventListener('focusout', handleFocusOut, true);
    window.addEventListener('keydown', handleKeyDown, { passive: true });
    document.addEventListener('visibilitychange', handleVisibilityChange);

    // Initial check in case keyboard is already visible on mount
    evaluateVisualViewport();

    return () => {
      disposed = true;
      clearTimer(closeTimer);
      clearTimer(fallbackOpenTimer);
      clearTimer(fallbackBlurTimer);
      clearTimer(baselineSettleTimer);
      capacitorHandles.forEach((h) => {
        try {
          h?.remove?.();
        } catch {}
      });
      nativeShowEvents.forEach((evt) => window.removeEventListener(evt, handleNativeShow));
      nativeHideEvents.forEach((evt) => window.removeEventListener(evt, handleNativeHide));
      if (virtualKeyboard?.removeEventListener) {
        virtualKeyboard.removeEventListener('geometrychange', handleVirtualKeyboardGeometry);
      }
      if (vv) {
        vv.removeEventListener('resize', evaluateVisualViewport);
        vv.removeEventListener('scroll', evaluateVisualViewport);
      }
      window.removeEventListener('resize', evaluateVisualViewport);
      window.removeEventListener('orientationchange', evaluateVisualViewport);
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('touchstart', handlePointerDown, true);
      document.removeEventListener('focusin', handleFocusIn, true);
      document.removeEventListener('focusout', handleFocusOut, true);
      window.removeEventListener('keydown', handleKeyDown);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  // Expose keyboard visibility to CSS so dock clearance padding collapses cleanly everywhere
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (keyboardOpen) {
      document.documentElement.dataset.keyboardOpen = 'true';
    } else {
      delete document.documentElement.dataset.keyboardOpen;
    }
    return () => {
      delete document.documentElement.dataset.keyboardOpen;
    };
  }, [keyboardOpen]);

  return keyboardOpen;
}

/**
 * Returns both global software keyboard visibility and any VisualViewport bottom inset
 * (non-zero in overlay-mode WebViews / iOS Safari where layout height does not shrink).
 */
export function useKeyboardViewportInset(): { keyboardOpen: boolean; keyboardInsetPx: number } {
  const keyboardOpen = useKeyboardOpen();
  const [keyboardInsetPx, setKeyboardInsetPx] = useState(0);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const vv = window.visualViewport;
    if (!vv) {
      setKeyboardInsetPx(0);
      return;
    }

    const measure = () => {
      if (!isMobileDockViewport()) {
        setKeyboardInsetPx(0);
        return;
      }
      const gap = Math.max(0, Math.round(window.innerHeight - (vv.height + vv.offsetTop)));
      setKeyboardInsetPx(gap > 40 ? gap : 0);
    };

    measure();
    vv.addEventListener('resize', measure);
    vv.addEventListener('scroll', measure);
    window.addEventListener('resize', measure, { passive: true });
    return () => {
      vv.removeEventListener('resize', measure);
      vv.removeEventListener('scroll', measure);
      window.removeEventListener('resize', measure);
    };
  }, [keyboardOpen]);

  return { keyboardOpen, keyboardInsetPx: keyboardOpen ? keyboardInsetPx : 0 };
}
