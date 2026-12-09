import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { useWaveChord } from '../../context/WaveChordContext';
import { prefersSystemReducedMotion } from '../../lib/haptics';

interface ListenBrainzTokenDialogProps {
  open: boolean;
  onClose: () => void;
}

export const ListenBrainzTokenDialog: React.FC<ListenBrainzTokenDialogProps> = ({
  open,
  onClose,
}) => {
  const {
    listenBrainzStatus,
    connectListenBrainz,
    disconnectListenBrainz,
    preferences,
  } = useWaveChord();

  const [tokenInput, setTokenInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTokenInput('');
    setErrorMsg(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, busy, onClose]);

  const handleSave = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (busy) return;
    const clean = tokenInput.trim();
    if (!clean) {
      setErrorMsg('Enter your ListenBrainz user token.');
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    const result = await connectListenBrainz(clean);
    setBusy(false);
    if (result.ok) {
      setTokenInput('');
      onClose();
    } else {
      setErrorMsg(result.message || 'Invalid ListenBrainz user token.');
    }
  };

  const handleDisconnect = async () => {
    if (busy) return;
    setBusy(true);
    await disconnectListenBrainz();
    setBusy(false);
    onClose();
  };

  const reduceMotion = preferences.reduceMotion || prefersSystemReducedMotion();
  const isConnected = Boolean(listenBrainzStatus?.connected);

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center px-6 pb-[env(safe-area-inset-bottom,0px)]"
          role="dialog"
          aria-modal="true"
          aria-label="ListenBrainz token"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0.08 : 0.16 }}
            onClick={() => {
              if (!busy) onClose();
            }}
            className="fixed inset-0 bg-black/32 dark:bg-black/58 backdrop-blur-[6px]"
          />

          <motion.form
            onSubmit={handleSave}
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 6 }}
            transition={
              reduceMotion
                ? { duration: 0.1 }
                : { type: 'spring', stiffness: 440, damping: 32, mass: 0.78 }
            }
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full max-w-[330px] rounded-[26px] bg-white/95 dark:bg-[#1c1c1e]/95 backdrop-blur-2xl border border-black/[0.06] dark:border-white/[0.1] shadow-2xl overflow-hidden text-center select-none"
          >
            <div className="px-6 pt-6 pb-5">
              <h2 className="text-[18px] font-bold tracking-tight text-zinc-950 dark:text-white">
                ListenBrainz token
              </h2>
              <p className="mt-1.5 text-[13.5px] leading-[1.38] text-zinc-700 dark:text-zinc-300">
                {isConnected
                  ? `Connected as ${listenBrainzStatus?.username || 'ListenBrainz'}. Paste a new token to update.`
                  : 'Paste your ListenBrainz user token to enable scrobbling.'}
              </p>

              <input
                type="password"
                value={tokenInput}
                onChange={(e) => {
                  setTokenInput(e.target.value);
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="API token"
                autoComplete="off"
                spellCheck={false}
                autoFocus
                aria-label="ListenBrainz API token"
                className="mt-4 w-full rounded-[12px] bg-black/[0.05] dark:bg-white/[0.09] px-3.5 py-2.5 text-[14.5px] text-zinc-950 dark:text-white placeholder:text-zinc-500 dark:placeholder:text-zinc-400 focus:outline-none focus:ring-2 focus:ring-black/15 dark:focus:ring-white/20"
              />

              {errorMsg && (
                <p className="mt-2 text-[12.5px] font-medium text-rose-600 dark:text-rose-400">
                  {errorMsg}
                </p>
              )}
            </div>

            <div className="border-t border-black/[0.08] dark:border-white/[0.08] divide-y divide-black/[0.08] dark:divide-white/[0.08]">
              <button
                type="submit"
                disabled={busy}
                className="w-full py-3.5 text-[16px] font-semibold text-zinc-950 dark:text-white hover:bg-black/[0.04] active:bg-black/[0.07] dark:hover:bg-white/[0.05] dark:active:bg-white/[0.09] transition-colors disabled:opacity-45"
              >
                {busy ? 'Verifying...' : 'Save'}
              </button>

              {isConnected && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={handleDisconnect}
                  className="w-full py-3.5 text-[16px] font-medium text-rose-600 dark:text-rose-400 hover:bg-black/[0.04] active:bg-black/[0.07] dark:hover:bg-white/[0.05] dark:active:bg-white/[0.09] transition-colors disabled:opacity-45"
                >
                  Disconnect
                </button>
              )}

              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className="w-full py-3.5 text-[16px] font-medium text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.04] active:bg-black/[0.07] dark:hover:bg-white/[0.05] dark:active:bg-white/[0.09] transition-colors disabled:opacity-45"
              >
                Cancel
              </button>
            </div>
          </motion.form>
        </div>
      )}
    </AnimatePresence>
  );
};

interface LastFmAuthDialogProps {
  open: boolean;
  onClose: () => void;
}

export const LastFmAuthDialog: React.FC<LastFmAuthDialogProps> = ({ open, onClose }) => {
  const {
    lastFmStatus,
    lastFmConnecting,
    connectLastFm,
    disconnectLastFm,
    preferences,
  } = useWaveChord();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, onClose]);

  const reduceMotion = preferences.reduceMotion || prefersSystemReducedMotion();
  const isConnected = Boolean(lastFmStatus?.connected);
  const isConfigured = lastFmStatus?.configured !== false;

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center px-6 pb-[env(safe-area-inset-bottom,0px)]"
          role="dialog"
          aria-modal="true"
          aria-label="Last.fm authorization"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0.08 : 0.16 }}
            onClick={onClose}
            className="fixed inset-0 bg-black/32 dark:bg-black/58 backdrop-blur-[6px]"
          />

          <motion.div
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.95, y: 6 }}
            transition={
              reduceMotion
                ? { duration: 0.1 }
                : { type: 'spring', stiffness: 440, damping: 32, mass: 0.78 }
            }
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full max-w-[330px] rounded-[26px] bg-white/95 dark:bg-[#1c1c1e]/95 backdrop-blur-2xl border border-black/[0.06] dark:border-white/[0.1] shadow-2xl overflow-hidden text-center select-none"
          >
            <div className="px-6 pt-6 pb-5">
              <h2 className="text-[18px] font-bold tracking-tight text-zinc-950 dark:text-white">
                Last.fm
              </h2>
              <p className="mt-1.5 text-[13.5px] leading-[1.38] text-zinc-700 dark:text-zinc-300">
                {isConnected
                  ? `Signed in as ${lastFmStatus?.username || 'Last.fm'}.`
                  : isConfigured
                    ? 'Authorize your Last.fm account on Last.fm to enable scrobbling.'
                    : 'Last.fm API credentials are not configured on this server.'}
              </p>
            </div>

            <div className="border-t border-black/[0.08] dark:border-white/[0.08] divide-y divide-black/[0.08] dark:divide-white/[0.08]">
              {!isConnected ? (
                <button
                  type="button"
                  disabled={!isConfigured || lastFmConnecting}
                  onClick={async () => {
                    onClose();
                    await connectLastFm();
                  }}
                  className="w-full py-3.5 text-[16px] font-semibold text-zinc-950 dark:text-white hover:bg-black/[0.04] active:bg-black/[0.07] dark:hover:bg-white/[0.05] dark:active:bg-white/[0.09] transition-colors disabled:opacity-40"
                >
                  {lastFmConnecting ? 'Opening Last.fm...' : 'Sign in'}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={async () => {
                    await disconnectLastFm();
                    onClose();
                  }}
                  className="w-full py-3.5 text-[16px] font-medium text-rose-600 dark:text-rose-400 hover:bg-black/[0.04] active:bg-black/[0.07] dark:hover:bg-white/[0.05] dark:active:bg-white/[0.09] transition-colors"
                >
                  Disconnect
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                className="w-full py-3.5 text-[16px] font-medium text-zinc-700 dark:text-zinc-300 hover:bg-black/[0.04] active:bg-black/[0.07] dark:hover:bg-white/[0.05] dark:active:bg-white/[0.09] transition-colors"
              >
                Cancel
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
