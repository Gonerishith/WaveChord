import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  LogOut,
  Shield,
} from 'lucide-react';
import { AppIcon } from './AppIcon';
import { useWaveChord } from '../context/WaveChordContext';

interface ProfileMenuModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export const ProfileMenuModal: React.FC<ProfileMenuModalProps> = ({ isOpen, onClose }) => {
  const { user, logout, setAuthModalOpen, setActiveSection, providerStatuses, pushToast } =
    useWaveChord();

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div
        className="fixed inset-0 z-50 bg-black/60 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
        onClick={onClose}
      >
        <motion.div
          initial={{ opacity: 0, y: 32, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 24, scale: 0.96 }}
          transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
          onClick={(e) => e.stopPropagation()}
          className="w-full sm:max-w-md rounded-t-[28px] sm:rounded-3xl border border-zinc-900/10 dark:border-white/12 bg-white/92 dark:bg-[#111116]/88 wc-glass-sheet p-6 text-zinc-900 dark:text-white space-y-6 overflow-hidden"
        >
          {/* Header */}
          <div className="flex items-center justify-between">
            <h2 className="font-display text-lg font-bold tracking-tight">Account &amp; Profile</h2>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close profile menu"
              className="p-2 rounded-full bg-zinc-900/[0.05] dark:bg-white/10 text-zinc-500 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-white transition-colors"
            >
              <AppIcon name="close" className="w-4 h-4" />
            </button>
          </div>

          {/* User Card */}
          <div className="flex items-center gap-4 p-4 rounded-2xl wc-card-surface">
            {user?.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'User'}
                referrerPolicy="no-referrer"
                className="w-14 h-14 rounded-full object-cover shrink-0 ring-2 ring-amber-500/40"
              />
            ) : (
              <div className="w-14 h-14 rounded-full bg-amber-500/20 text-amber-500 flex items-center justify-center font-bold text-lg shrink-0">
                {user?.displayName ? user.displayName.charAt(0).toUpperCase() : 'W'}
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="font-display text-base font-bold truncate">
                {user?.displayName || (user ? 'Google Account' : 'Guest Listener')}
              </p>
              <p className="text-xs text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                {user?.email || 'Listening locally in IndexedDB mode'}
              </p>
              <span className="inline-flex items-center gap-1.5 mt-2 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                <AppIcon name="check-circle" className="w-3.5 h-3.5 shrink-0" />
                {user ? 'Active Session · Synced' : 'Guest Mode Active'}
              </span>
            </div>
          </div>

          {/* Actions List */}
          <div className="space-y-1.5 divide-y divide-zinc-100 dark:divide-white/5">
            <div className="space-y-1.5 pb-3">
              {user ? (
                <button
                  type="button"
                  onClick={() => {
                    logout();
                    onClose();
                  }}
                  className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 transition-colors text-left"
                >
                  <LogOut className="w-4 h-4" />
                  Sign Out
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    setAuthModalOpen(true);
                  }}
                  style={{ backgroundColor: 'var(--wc-accent)', color: 'var(--wc-accent-fg)' }}
                  className="w-full flex items-center justify-center gap-2 px-4 py-3 rounded-xl text-xs font-semibold shadow-md"
                >
                  Sign In with Google Account
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  onClose();
                  setAuthModalOpen(true);
                }}
                className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors text-left"
              >
                <AppIcon name="collaborative-playlist" className="w-4 h-4" />
                Switch or Add Google Account
              </button>
            </div>

            <div className="pt-3 space-y-1.5">
              <div className="px-3.5 py-1 flex items-center justify-between text-xs font-semibold text-zinc-400 uppercase tracking-wider">
                <span>Connected Audio Sources</span>
                <Shield className="w-3.5 h-3.5" />
              </div>

              {providerStatuses.map((p) => (
                <div
                  key={p.id}
                  className="flex items-center justify-between px-3.5 py-2 rounded-xl text-xs text-zinc-700 dark:text-zinc-300 bg-zinc-900/[0.03] dark:bg-white/[0.035]"
                >
                  <span className="font-medium truncate pr-2">{p.name}</span>
                  <span
                    className={`inline-flex items-center gap-1 font-semibold whitespace-nowrap shrink-0 ${
                      p.configured ? 'text-emerald-500' : 'text-zinc-400'
                    }`}
                  >
                    {p.configured && <AppIcon name="check-circle" className="w-3.5 h-3.5" />}
                    {p.configured ? 'Active' : 'Optional'}
                  </span>
                </div>
              ))}

              <button
                type="button"
                onClick={() => {
                  onClose();
                  setActiveSection('settings');
                }}
                className="w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm font-medium text-zinc-700 dark:text-zinc-200 hover:bg-zinc-100 dark:hover:bg-white/10 transition-colors text-left mt-2"
              >
                <AppIcon name="settings" className="w-4 h-4" />
                Open Advanced Settings
              </button>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
