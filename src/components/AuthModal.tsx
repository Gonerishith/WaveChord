import React, { useEffect, useState } from 'react';
import { Lock, Mail } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useWaveChord } from '../context/WaveChordContext';
import { prefersSystemReducedMotion } from '../lib/haptics';
import { AppIcon } from './AppIcon';

export const AuthModal: React.FC = () => {
  const { authModalOpen, setAuthModalOpen, loginGoogle, loginEmail, registerEmail, firebaseAvailable, preferences } =
    useWaveChord();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reduceMotion = preferences.reduceMotion || prefersSystemReducedMotion();

  useEffect(() => {
    if (!authModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAuthModalOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [authModalOpen, setAuthModalOpen]);

  const handleGoogle = async () => {
    setBusy(true);
    setError(null);
    try {
      await loginGoogle();
    } catch (err: any) {
      setError(err?.message || 'Google sign-in was cancelled or blocked.');
    } finally {
      setBusy(false);
    }
  };

  const handleEmailSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (mode === 'signin') {
        await loginEmail(email, password);
      } else {
        await registerEmail(email, password, displayName);
      }
    } catch (err: any) {
      const code = err?.code || '';
      if (code === 'auth/operation-not-allowed') {
        setError(
          'Email/Password sign-in is not yet enabled in your Firebase Console (Authentication > Sign-in method > Email/Password). Use Google Sign-In or Guest Mode right now.'
        );
      } else if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
        setError('Invalid email or password.');
      } else if (code === 'auth/weak-password') {
        setError('Please choose a password with at least 6 characters.');
      } else {
        setError(err?.message || 'Authentication failed.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {authModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Sign in to WaveChord"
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
                  {mode === 'signin' ? 'Sign in to WaveChord' : 'Create your account'}
                </h2>
                <p className="mt-1 text-[13px] text-zinc-600 dark:text-white/55">
                  Sync playlists, favorites, and listening history across devices. Guest Mode always remains available.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                aria-label="Close sign in dialog"
                className="w-10 h-10 rounded-full bg-black/[0.06] dark:bg-white/[0.08] text-zinc-700 dark:text-white/75 hover:text-zinc-950 dark:hover:text-white hover:bg-black/[0.11] dark:hover:bg-white/[0.14] flex items-center justify-center transition-colors shrink-0"
              >
                <AppIcon name="close" className="w-4 h-4" />
              </button>
            </div>

        {!firebaseAvailable ? (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-200">
            Firebase Authentication is not configured in this deployment. You can continue using WaveChord in Guest Mode with full local IndexedDB storage.
          </div>
        ) : (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={handleGoogle}
              className="w-full flex items-center justify-center gap-3 rounded-xl wc-card-surface px-4 py-3 text-sm font-semibold text-zinc-900 dark:text-zinc-100 hover:bg-zinc-900/[0.06] dark:hover:bg-white/[0.1] transition-colors disabled:opacity-50"
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" aria-hidden="true">
                <path fill="#4285F4" d="M23.745 12.27c0-.79-.07-1.54-.19-2.27h-11.3v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58v3h3.86c2.26-2.09 3.56-5.17 3.56-8.82z" />
                <path fill="#34A853" d="M12.255 24c3.24 0 5.95-1.08 7.93-2.91l-3.86-3c-1.08.72-2.45 1.16-4.07 1.16-3.13 0-5.78-2.11-6.73-4.96h-3.98v3.09C3.515 21.3 7.565 24 12.255 24z" />
                <path fill="#FBBC05" d="M5.525 14.29c-.25-.72-.38-1.49-.38-2.29s.14-1.57.38-2.29V6.62h-3.98a11.86 11.86 0 000 10.76l3.98-3.09z" />
                <path fill="#EA4335" d="M12.255 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C18.205 1.19 15.495 0 12.255 0c-4.69 0-8.74 2.7-10.71 6.62l3.98 3.09c.95-2.85 3.6-4.96 6.73-4.96z" />
              </svg>
              Continue with Google
            </button>

            <div className="flex items-center gap-3 text-xs text-zinc-500">
              <div className="h-px flex-1 bg-zinc-900/10 dark:bg-white/10" />
              <span>or use email</span>
              <div className="h-px flex-1 bg-zinc-900/10 dark:bg-white/10" />
            </div>

            <form onSubmit={handleEmailSubmit} className="space-y-3">
              {mode === 'signup' && (
                <div className="relative">
                  <AppIcon name="account" className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3.5" />
                  <input
                    type="text"
                    required
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    placeholder="Display name"
                    maxLength={120}
                    className="w-full rounded-xl border border-zinc-900/10 dark:border-white/10 bg-zinc-900/[0.04] dark:bg-white/[0.05] pl-10 pr-4 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
                  />
                </div>
              )}

              <div className="relative">
                <Mail className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3.5" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="Email address"
                  className="w-full rounded-xl border border-zinc-900/10 dark:border-white/10 bg-zinc-900/[0.04] dark:bg-white/[0.05] pl-10 pr-4 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
                />
              </div>

              <div className="relative">
                <Lock className="w-4 h-4 text-zinc-400 absolute left-3.5 top-3.5" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Password"
                  className="w-full rounded-xl border border-zinc-900/10 dark:border-white/10 bg-zinc-900/[0.04] dark:bg-white/[0.05] pl-10 pr-4 py-2.5 text-sm text-zinc-900 dark:text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-amber-500"
                />
              </div>

              {error && (
                <p className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-300 leading-relaxed">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={busy}
                style={{ backgroundColor: 'var(--wc-accent)', color: 'var(--wc-accent-fg)' }}
                className="w-full rounded-xl py-2.5 text-sm font-semibold transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                {busy ? 'Please wait...' : mode === 'signin' ? 'Sign In' : 'Create Account'}
              </button>
            </form>

            <div className="flex items-center justify-between text-xs text-zinc-500 dark:text-zinc-400 pt-1">
              <button
                type="button"
                onClick={() => {
                  setMode(mode === 'signin' ? 'signup' : 'signin');
                  setError(null);
                }}
                className="hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
              >
                {mode === 'signin' ? 'Need an account? Sign up' : 'Already have an account? Sign in'}
              </button>
              <button
                type="button"
                onClick={() => setAuthModalOpen(false)}
                className="hover:text-zinc-900 dark:hover:text-zinc-100 transition-colors"
              >
                Continue as Guest
              </button>
            </div>
          </>
        )}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
