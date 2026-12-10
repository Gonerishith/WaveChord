import React, { useState } from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWA';
import { AppIcon } from './AppIcon';

export const PWAInstallButton: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        className={`w-full inline-flex items-center justify-center gap-2 rounded-2xl wc-glass-control text-zinc-900 dark:text-zinc-100 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 ${
          compact ? 'px-3 py-2 text-xs font-semibold' : 'px-4 py-2.5 text-sm font-semibold'
        }`}
      >
        <AppIcon name="download" className="w-4 h-4" />
        Install App
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className={`w-full inline-flex items-center justify-center gap-2 rounded-2xl wc-glass-control text-zinc-900 dark:text-zinc-100 active:scale-[0.98] transition-all whitespace-nowrap shrink-0 ${
            compact ? 'px-3 py-2 text-xs font-semibold' : 'px-4 py-2.5 text-sm font-semibold'
          }`}
        >
          <AppIcon name="download" className="w-4 h-4" />
          Install on iOS
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 dark:bg-black/68 backdrop-blur-md p-4">
            <div className="relative w-full max-w-sm rounded-[26px] wc-glass-dialog wc-liquid-rim p-6 text-zinc-950 dark:text-zinc-100 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-semibold">Install WaveChord on iOS</h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  aria-label="Close"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-500 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-black/[0.06] dark:hover:bg-white/[0.10] transition-colors"
                >
                  <AppIcon name="close" className="w-4 h-4" />
                </button>
              </div>
              <p className="text-sm text-zinc-600 dark:text-zinc-400 leading-relaxed">
                1. Tap the <strong className="text-zinc-950 dark:text-zinc-100">Share</strong> button in Safari&apos;s toolbar.<br />
                2. Scroll down and select <strong className="text-zinc-950 dark:text-zinc-100">Add to Home Screen</strong>.
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full rounded-2xl bg-zinc-950 dark:bg-white py-2.5 text-sm font-semibold text-white dark:text-zinc-950 hover:opacity-90 active:scale-[0.98] transition-all"
              >
                Got it
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();
  if (isOnline) return null;

  return (
    <div className="fixed top-4 right-4 z-50 flex items-center gap-2 rounded-2xl wc-glass-toast wc-liquid-rim ring-1 ring-inset ring-amber-500/35 px-3.5 py-2 text-xs font-medium text-amber-800 dark:text-amber-200">
      <WifiOff className="w-3.5 h-3.5 shrink-0" />
      Offline Mode — Local &amp; saved tracks remain playable
    </div>
  );
};
