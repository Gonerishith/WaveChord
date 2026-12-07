import React from 'react';
import { CheckCircle2, LogIn, LogOut, Settings, UserPlus, X, User as UserIcon } from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';

export const AccountMenuModal: React.FC = () => {
  const { user, accountMenuOpen, setAccountMenuOpen, loginGoogle, logout, setActiveSection, setAuthModalOpen } = useWaveChord();

  if (!accountMenuOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-md animate-in fade-in duration-200">
      <div
        className="w-full max-w-sm bg-zinc-950 border border-white/15 rounded-3xl p-5 space-y-5 shadow-2xl text-white relative"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-bold tracking-tight">Switch account</h2>
          <button
            type="button"
            onClick={() => setAccountMenuOpen(false)}
            className="w-8 h-8 rounded-full bg-white/10 flex items-center justify-center text-zinc-400 hover:text-white transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Current Active Account Card */}
        <div className="space-y-3">
          <p className="text-xs font-semibold text-zinc-400 uppercase tracking-wider">Active Account</p>
          <div className="flex items-center justify-between p-3.5 rounded-2xl bg-white/[0.08] border border-white/12">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="w-12 h-12 rounded-full overflow-hidden bg-zinc-800 shrink-0 border border-white/20">
                {user?.photoURL ? (
                  <img src={user.photoURL} alt={user.displayName || 'User'} className="w-full h-full object-cover" />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-zinc-400">
                    <UserIcon className="w-5 h-5" />
                  </div>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-bold text-white truncate">
                  {user?.displayName || user?.email || 'Guest User'}
                </p>
                <p className="text-xs text-zinc-400 truncate">
                  {user?.email || 'Local IndexedDB Session'}
                </p>
              </div>
            </div>
            <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0" />
          </div>
        </div>

        {/* Actions list */}
        <div className="space-y-2 pt-1 border-t border-white/10">
          <button
            type="button"
            onClick={async () => {
              setAccountMenuOpen(false);
              try {
                await loginGoogle();
              } catch {
                setAuthModalOpen(true);
              }
            }}
            className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-white/10 text-left text-sm font-medium transition-colors"
          >
            <UserPlus className="w-4 h-4 text-zinc-400" />
            <span>Add another Google account</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setAccountMenuOpen(false);
              setActiveSection('settings');
            }}
            className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-white/10 text-left text-sm font-medium transition-colors"
          >
            <Settings className="w-4 h-4 text-zinc-400" />
            <span>Settings &amp; Audio Sources</span>
          </button>

          {user ? (
            <button
              type="button"
              onClick={async () => {
                setAccountMenuOpen(false);
                await logout();
              }}
              className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-rose-500/20 text-left text-sm font-medium text-rose-400 transition-colors"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign out</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                setAccountMenuOpen(false);
                setAuthModalOpen(true);
              }}
              className="w-full flex items-center gap-3 p-3 rounded-xl hover:bg-white/10 text-left text-sm font-medium text-emerald-400 transition-colors"
            >
              <LogIn className="w-4 h-4" />
              <span>Sign in with Google or Email</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
