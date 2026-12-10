import React, { useEffect } from 'react';
import { Check, LogOut, Plus, Settings, User, UserCog } from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useWaveChord } from '../context/WaveChordContext';
import { prefersSystemReducedMotion, triggerHaptic } from '../lib/haptics';

export const AccountMenuModal: React.FC = () => {
  const {
    user,
    accountMenuOpen,
    setAccountMenuOpen,
    setActiveSection,
    setSettingsSubView,
    setAuthModalOpen,
    ytMusicStatus,
    startYtMusicSignIn,
    selectYtMusicProfile,
    logout,
    preferences,
  } = useWaveChord();

  useEffect(() => {
    if (!accountMenuOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setAccountMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [accountMenuOpen, setAccountMenuOpen]);

  const activeProfile = ytMusicStatus?.activeProfile;
  const fallbackEmailPrefix = user?.email ? user.email.split('@')[0] : 'ytm';

  const accountName =
    activeProfile?.name ||
    preferences.activeAccountName ||
    user?.displayName ||
    'YouTube Music Listener';

  const rawHandle =
    activeProfile?.handle ||
    preferences.activeAccountHandle ||
    (user ? `@${fallbackEmailPrefix}` : '@youtubemusic');

  const accountHandle = rawHandle.startsWith('@') ? rawHandle : `@${rawHandle}`;
  const avatarUrl = activeProfile?.avatarUrl || user?.photoURL || '';

  const availableProfiles = ytMusicStatus?.availableProfiles || [];
  const reduceMotion = preferences.reduceMotion || prefersSystemReducedMotion();

  return (
    <AnimatePresence>
      {accountMenuOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center px-5"
          role="dialog"
          aria-modal="true"
          aria-label="Switch account"
        >
          {/* Dimmed & blurred backdrop keeping underlying screen subtly visible */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: reduceMotion ? 0.08 : 0.18, ease: 'easeOut' }}
            onClick={() => setAccountMenuOpen(false)}
            className="fixed inset-0 bg-black/34 dark:bg-black/62 backdrop-blur-[8px]"
          />

          {/* Floating rounded Liquid Glass / Frosted panel matching Switch account reference */}
          <motion.div
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, scale: 0.94, y: 10 }}
            transition={
              reduceMotion
                ? { duration: 0.1 }
                : { type: 'spring', stiffness: 420, damping: 32, mass: 0.78 }
            }
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full max-w-[356px] rounded-[28px] bg-white/95 dark:bg-[#1c1c1e]/94 backdrop-blur-2xl border border-black/[0.06] dark:border-white/[0.1] shadow-2xl overflow-hidden text-zinc-950 dark:text-white select-none"
          >
            {/* Header matching reference: bold "Switch account" + muted handle */}
            <div className="px-5 pt-5 pb-3">
              <h2 className="text-[20px] font-bold tracking-[-0.015em] text-zinc-950 dark:text-white leading-tight">
                Switch account
              </h2>
              <p className="mt-1.5 text-[13px] font-medium text-zinc-500 dark:text-zinc-400 tracking-tight truncate">
                {accountHandle}
              </p>
            </div>

            {/* Available profiles (or current account row) */}
            <div className="px-2.5 pb-1.5 space-y-1 max-h-[38vh] overflow-y-auto">
              {availableProfiles.length > 0 ? (
                availableProfiles.map((prof) => {
                  const profHandle = prof.handle
                    ? prof.handle.startsWith('@')
                      ? prof.handle
                      : `@${prof.handle}`
                    : accountHandle;
                  return (
                    <button
                      key={prof.id}
                      type="button"
                      onClick={() => {
                        triggerHaptic('selection');
                        if (!prof.isSelected) {
                          selectYtMusicProfile(prof.id);
                        }
                        setAccountMenuOpen(false);
                      }}
                      className={`w-full flex items-center gap-3.5 px-3 py-2.5 rounded-2xl transition-colors text-left ${
                        prof.isSelected
                          ? 'bg-black/[0.04] dark:bg-white/[0.06]'
                          : 'hover:bg-black/[0.04] dark:hover:bg-white/[0.05]'
                      }`}
                    >
                      <div className="w-11 h-11 rounded-full bg-black/[0.07] dark:bg-zinc-800 border border-black/[0.08] dark:border-white/[0.1] flex items-center justify-center overflow-hidden shrink-0">
                        {prof.avatarUrl ? (
                          <img
                            src={prof.avatarUrl}
                            alt={prof.name}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <User className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="text-[15.5px] font-semibold text-zinc-950 dark:text-white truncate leading-snug">
                          {prof.name}
                        </p>
                        <p className="text-[13px] text-zinc-500 dark:text-zinc-400 truncate leading-snug">
                          {prof.isBrandAccount && prof.byline
                            ? `${profHandle} · ${prof.byline}`
                            : profHandle}
                        </p>
                      </div>
                      {prof.isSelected && (
                        <Check className="w-5 h-5 text-zinc-950 dark:text-white shrink-0 mr-1" strokeWidth={2} />
                      )}
                    </button>
                  );
                })
              ) : (
                <button
                  type="button"
                  onClick={() => setAccountMenuOpen(false)}
                  className="w-full flex items-center gap-3.5 px-3 py-2.5 rounded-2xl hover:bg-black/[0.04] dark:hover:bg-white/[0.05] transition-colors text-left"
                >
                  <div className="w-11 h-11 rounded-full bg-black/[0.07] dark:bg-zinc-800/90 border border-black/[0.08] dark:border-white/[0.1] flex items-center justify-center overflow-hidden shrink-0">
                    {avatarUrl ? (
                      <img
                        src={avatarUrl}
                        alt={accountName}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <User className="w-5 h-5 text-zinc-600 dark:text-zinc-300" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-[15.5px] font-semibold text-zinc-950 dark:text-white truncate leading-snug">
                      {accountName}
                    </p>
                    <p className="text-[13px] text-zinc-500 dark:text-zinc-400 truncate leading-snug">
                      {accountHandle}
                    </p>
                  </div>
                  <Check className="w-5 h-5 text-zinc-950 dark:text-white shrink-0 mr-1" strokeWidth={2} />
                </button>
              )}
            </div>

            {/* Action rows matching reference + Sign out */}
            <div className="px-2.5 pt-1 pb-3 space-y-0.5">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setAccountMenuOpen(false);
                  if (!user) {
                    setAuthModalOpen(true);
                  } else {
                    startYtMusicSignIn();
                  }
                }}
                className="w-full flex items-center gap-4 px-3.5 py-3 rounded-2xl text-[15.5px] font-medium text-zinc-950 dark:text-zinc-100 hover:bg-black/[0.045] active:bg-black/[0.08] dark:hover:bg-white/[0.06] dark:active:bg-white/[0.1] transition-colors text-left"
              >
                <span className="w-7 flex items-center justify-center shrink-0">
                  <Plus className="w-[21px] h-[21px] text-zinc-950 dark:text-zinc-100" strokeWidth={1.85} />
                </span>
                <span>Add account</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setAccountMenuOpen(false);
                  setSettingsSubView('accountIntegrations');
                  setActiveSection('settings');
                }}
                className="w-full flex items-center gap-4 px-3.5 py-3 rounded-2xl text-[15.5px] font-medium text-zinc-950 dark:text-zinc-100 hover:bg-black/[0.045] active:bg-black/[0.08] dark:hover:bg-white/[0.06] dark:active:bg-white/[0.1] transition-colors text-left"
              >
                <span className="w-7 flex items-center justify-center shrink-0">
                  <UserCog className="w-[20px] h-[20px] text-zinc-950 dark:text-zinc-100" strokeWidth={1.85} />
                </span>
                <span>Manage accounts</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setAccountMenuOpen(false);
                  setSettingsSubView('main');
                  setActiveSection('settings');
                }}
                className="w-full flex items-center gap-4 px-3.5 py-3 rounded-2xl text-[15.5px] font-medium text-zinc-950 dark:text-zinc-100 hover:bg-black/[0.045] active:bg-black/[0.08] dark:hover:bg-white/[0.06] dark:active:bg-white/[0.1] transition-colors text-left"
              >
                <span className="w-7 flex items-center justify-center shrink-0">
                  <Settings className="w-[20px] h-[20px] text-zinc-950 dark:text-zinc-100" strokeWidth={1.85} />
                </span>
                <span>Settings</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  triggerHaptic('medium');
                  setAccountMenuOpen(false);
                  void logout();
                }}
                className="w-full flex items-center gap-4 px-3.5 py-3 rounded-2xl text-[15.5px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 active:bg-rose-500/15 transition-colors text-left"
              >
                <span className="w-7 flex items-center justify-center shrink-0">
                  <LogOut className="w-[20px] h-[20px]" strokeWidth={1.85} />
                </span>
                <span>Sign out</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
};
