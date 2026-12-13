import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Check, Copy, ExternalLink, Loader2, LogOut } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useWaveChord } from '../context/WaveChordContext';
import { prefersSystemReducedMotion } from '../lib/haptics';
import { getYtmStatus, startYtmDeviceLogin } from '../services/ytmClient';
import { AppIcon } from './AppIcon';
import { useSelectedAppIcon } from '../lib/appIcons';

const GoogleLogo: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="#4285F4"
      d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z"
    />
    <path
      fill="#34A853"
      d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96H1.29v3.09C3.26 21.3 7.31 24 12 24z"
    />
    <path
      fill="#FBBC05"
      d="M5.27 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.98-3.09z"
    />
    <path
      fill="#EA4335"
      d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z"
    />
  </svg>
);

const YouTubeMusicLogo: React.FC<{ className?: string }> = ({ className = 'w-6 h-6' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="10" fill="#FF0033" />
    <circle cx="12" cy="12" r="5.3" stroke="#FFFFFF" strokeWidth="1.4" />
    <path d="M10.4 9.5L14.8 12L10.4 14.5V9.5Z" fill="#FFFFFF" />
  </svg>
);

interface DeviceFlowPanelProps {
  onConnected?: () => void;
}

export const YouTubeMusicDeviceFlowPanel: React.FC<DeviceFlowPanelProps> = ({ onConnected }) => {
  const {
    ytMusicStatus,
    sessionExpiredNotice,
    clearSessionExpiredNotice,
    refreshYtMusicStatus,
    syncYtMusicLibrary,
    refreshHomeFeed,
    pushToast,
  } = useWaveChord();

  const [starting, setStarting] = useState(false);
  const [userCode, setUserCode] = useState<string>(ytMusicStatus?.deviceCode?.userCode || '');
  const [verificationUrl, setVerificationUrl] = useState<string>(
    ytMusicStatus?.deviceCode?.verificationUrl || 'https://www.google.com/device'
  );
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      stopPolling();
    };
  }, [stopPolling]);

  const beginPolling = useCallback(() => {
    stopPolling();
    pollTimerRef.current = window.setInterval(async () => {
      try {
        const status = await getYtmStatus();
        if (status.connected) {
          stopPolling();
          clearSessionExpiredNotice();
          await refreshYtMusicStatus();
          syncYtMusicLibrary().catch(() => {});
          refreshHomeFeed().catch(() => {});
          pushToast(
            `Connected YouTube Music as ${status.activeProfile?.name || 'YouTube Music Listener'}.`,
            'success'
          );
          onConnected?.();
        } else if (!status.authPending && status.error) {
          stopPolling();
          setError(status.error);
          setUserCode('');
        }
      } catch {
        // Keep polling on transient network hiccup
      }
    }, 3000);
  }, [
    clearSessionExpiredNotice,
    onConnected,
    pushToast,
    refreshHomeFeed,
    refreshYtMusicStatus,
    stopPolling,
    syncYtMusicLibrary,
  ]);

  useEffect(() => {
    if (ytMusicStatus?.authPending && ytMusicStatus.deviceCode?.userCode) {
      setUserCode(ytMusicStatus.deviceCode.userCode);
      setVerificationUrl(
        ytMusicStatus.deviceCode.verificationUrl || 'https://www.google.com/device'
      );
      beginPolling();
    }
  }, [ytMusicStatus?.authPending, ytMusicStatus?.deviceCode, beginPolling]);

  const handleStartSignIn = async () => {
    setStarting(true);
    setError(null);
    clearSessionExpiredNotice();
    try {
      const res = await startYtmDeviceLogin();
      if (res.connected) {
        await refreshYtMusicStatus();
        syncYtMusicLibrary().catch(() => {});
        refreshHomeFeed().catch(() => {});
        onConnected?.();
        return;
      }
      if (!res.ok || !res.user_code) {
        setError(res.error || 'Could not start YouTube Music TV device login.');
        return;
      }
      setUserCode(res.user_code);
      setVerificationUrl(res.verification_url || 'https://www.google.com/device');
      beginPolling();
    } catch (err: any) {
      setError(err?.message || 'Unable to start YouTube Music sign-in.');
    } finally {
      setStarting(false);
    }
  };

  const handleCopyCode = async () => {
    if (!userCode) return;
    try {
      await navigator.clipboard.writeText(userCode);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard restriction
    }
  };

  const activeExpiryBanner =
    sessionExpiredNotice ||
    (ytMusicStatus?.expired
      ? ytMusicStatus.error || 'Your YouTube Music session has expired. Please reconnect.'
      : null);

  return (
    <div className="space-y-5">
      {activeExpiryBanner && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-amber-500/35 bg-amber-500/12 px-4 py-3 text-left text-[13px] text-amber-800 dark:text-amber-200"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <span>{activeExpiryBanner}</span>
        </div>
      )}

      {!userCode ? (
        <button
          type="button"
          disabled={starting}
          onClick={handleStartSignIn}
          className="w-full flex items-center justify-center gap-3 rounded-2xl bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 px-5 py-3.5 text-[15px] font-semibold shadow-lg hover:opacity-92 active:scale-[0.99] transition-all disabled:opacity-55"
        >
          {starting ? (
            <>
              <Loader2 className="w-5 h-5 animate-spin" />
              <span>Starting YouTube Music sign-in...</span>
            </>
          ) : (
            <>
              <YouTubeMusicLogo className="w-5 h-5 shrink-0" />
              <span>Connect YouTube Music</span>
            </>
          )}
        </button>
      ) : (
        <div className="rounded-[22px] wc-glass-group p-4 space-y-4 text-center">
          <div className="space-y-1">
            <p className="text-[12px] font-semibold uppercase tracking-wider text-zinc-500 dark:text-zinc-400">
              Enter this code at google.com/device
            </p>
            <div className="flex items-center justify-center gap-2 pt-1">
              <span className="font-mono text-2xl sm:text-3xl font-bold tracking-[0.18em] text-zinc-950 dark:text-white select-all">
                {userCode}
              </span>
              <button
                type="button"
                onClick={handleCopyCode}
                aria-label="Copy device code"
                className="p-2 rounded-xl bg-black/[0.06] dark:bg-white/[0.09] text-zinc-700 dark:text-zinc-200 hover:bg-black/[0.1] dark:hover:bg-white/[0.15] transition-colors"
              >
                {copied ? <Check className="w-4 h-4 text-emerald-500" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <a
            href={verificationUrl}
            target="_blank"
            rel="noopener noreferrer"
            onClick={handleCopyCode}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 px-4 py-3 text-[14px] font-semibold hover:opacity-90 transition-opacity"
          >
            <span>Open google.com/device</span>
            <ExternalLink className="w-4 h-4" />
          </a>

          <div className="flex items-center justify-center gap-2 text-[12.5px] text-zinc-500 dark:text-zinc-400">
            <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-500" />
            <span>Waiting for YouTube Music authorization...</span>
          </div>
        </div>
      )}

      {error && (
        <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-600 dark:text-rose-300 leading-relaxed text-left">
          {error}
        </p>
      )}
    </div>
  );
};

interface GoogleSignInPanelProps {
  onSignedIn?: () => void;
}

const GoogleSignInPanel: React.FC<GoogleSignInPanelProps> = ({ onSignedIn }) => {
  const { signInWithGoogle, authSigningIn, firebaseAvailable, sessionExpiredNotice } = useWaveChord();
  const [error, setError] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setError(null);
    try {
      await signInWithGoogle();
      onSignedIn?.();
    } catch (err: any) {
      setError(err?.message || 'Unable to sign in with Google right now.');
    }
  };

  return (
    <div className="space-y-4">
      {sessionExpiredNotice && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-2xl border border-amber-500/35 bg-amber-500/12 px-4 py-3 text-left text-[13px] text-amber-800 dark:text-amber-200"
        >
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
          <span>{sessionExpiredNotice}</span>
        </div>
      )}

      <button
        type="button"
        disabled={authSigningIn || !firebaseAvailable}
        onClick={handleGoogleSignIn}
        className="w-full flex items-center justify-center gap-3 rounded-2xl bg-zinc-950 dark:bg-white text-white dark:text-zinc-950 px-5 py-3.5 text-[15px] font-semibold shadow-lg hover:opacity-92 active:scale-[0.99] transition-all disabled:opacity-55"
      >
        {authSigningIn ? (
          <>
            <Loader2 className="w-5 h-5 animate-spin" />
            <span>Signing in with Google...</span>
          </>
        ) : (
          <>
            <GoogleLogo className="w-5 h-5 shrink-0" />
            <span>Sign in with Google</span>
          </>
        )}
      </button>

      {!firebaseAvailable && (
        <p className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-700 dark:text-amber-300 leading-relaxed text-left">
          Firebase Authentication is not configured in this environment.
        </p>
      )}

      {error && (
        <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-600 dark:text-rose-300 leading-relaxed text-left">
          {error}
        </p>
      )}
    </div>
  );
};

export const YouTubeMusicSignInScreen: React.FC = () => {
  const { preferences } = useWaveChord();
  const selectedAppIcon = useSelectedAppIcon(preferences.appIcon);
  return (
    <div className="min-h-screen w-full wc-canvas-bg text-zinc-950 dark:text-white flex items-center justify-center px-5 py-10 select-none">
      <div className="relative w-full max-w-[400px] rounded-[30px] wc-glass-dialog wc-liquid-rim p-7 space-y-6 text-center">
        <div className="mx-auto w-14 h-14 rounded-2xl wc-card-surface flex items-center justify-center overflow-hidden">
          <img
            src={selectedAppIcon.img}
            alt="WaveChord"
            className="w-full h-full object-contain rounded-xl"
          />
        </div>

        <div className="space-y-1.5">
          <h1 className="font-display text-2xl font-extrabold tracking-tight text-zinc-950 dark:text-white">
            WaveChord
          </h1>
          <p className="text-[13.5px] text-zinc-500 dark:text-zinc-400 leading-relaxed">
            Sign in with your Google account to access your private library and connected music services.
          </p>
        </div>

        <GoogleSignInPanel />

        <p className="text-[11.5px] text-zinc-400 dark:text-zinc-500 leading-relaxed">
          Authenticated securely with Firebase. You can connect YouTube Music, Spotify, and other services separately in Settings.
        </p>
      </div>
    </div>
  );
};

export const AuthModal: React.FC = () => {
  const {
    authModalOpen,
    setAuthModalOpen,
    user,
    logout,
    preferences,
  } = useWaveChord();
  const reduceMotion = preferences.reduceMotion || prefersSystemReducedMotion();

  useEffect(() => {
    if (!authModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAuthModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authModalOpen, setAuthModalOpen]);

  return (
    <AnimatePresence>
      {authModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="WaveChord Account"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0.08 : 0.18 }}
            onClick={() => setAuthModalOpen(false)}
            className="fixed inset-0 bg-black/35 dark:bg-black/58 backdrop-blur-[6px]"
          />
          <motion.div
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 14 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 10 }}
            transition={
              reduceMotion
                ? { duration: 0.1 }
                : { type: 'spring', stiffness: 420, damping: 32, mass: 0.78 }
            }
            className="relative z-10 w-full max-w-md rounded-[28px] wc-glass-dialog wc-liquid-rim p-6 space-y-5 text-zinc-950 dark:text-white"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-bold text-zinc-950 dark:text-white tracking-tight">
                  WaveChord Account
                </h2>
                <p className="mt-1 text-[13px] text-zinc-600 dark:text-white/55">
                  Signed in with official Firebase Google Authentication.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                aria-label="Close dialog"
                className="w-10 h-10 rounded-full bg-black/[0.06] dark:bg-white/[0.08] text-zinc-700 dark:text-white/75 hover:text-zinc-950 dark:hover:text-white hover:bg-black/[0.11] dark:hover:bg-white/[0.14] flex items-center justify-center transition-colors shrink-0"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
            </div>

            {user ? (
              <div className="space-y-4">
                <div className="flex items-center gap-3.5 p-3.5 rounded-2xl wc-card-surface">
                  {user.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName || 'Google Account'}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-full object-cover shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-black/[0.08] dark:bg-white/[0.1] flex items-center justify-center shrink-0">
                      <GoogleLogo className="w-6 h-6" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-[15px] text-zinc-950 dark:text-white truncate">
                      {user.displayName || 'WaveChord Listener'}
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate">
                      {user.email || 'Google Account'}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={async () => {
                    setAuthModalOpen(false);
                    await logout();
                  }}
                  className="w-full flex items-center justify-center gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm font-semibold text-rose-600 dark:text-rose-300 hover:bg-rose-500/20 transition-colors"
                >
                  <LogOut className="w-4 h-4" />
                  <span>Sign out</span>
                </button>
              </div>
            ) : (
              <GoogleSignInPanel onSignedIn={() => setAuthModalOpen(false)} />
            )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
