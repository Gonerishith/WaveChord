import React from 'react';
import {
  Compass,
  FileAudio,
  Heart,
  History,
  Home,
  Library,
  ListMusic,
  LogIn,
  Radio,
  Search,
  Settings,
  Sparkles,
  User as UserIcon,
} from 'lucide-react';
import { useWaveChord, type NavSection } from '../context/WaveChordContext';
import { PWAInstallButton } from './PWAInstallButton';

interface NavItem {
  id: NavSection;
  label: string;
  icon: React.FC<{ className?: string }>;
}

const PRIMARY_NAV: NavItem[] = [
  { id: 'home', label: 'Home', icon: Home },
  { id: 'discover', label: 'Explore', icon: Compass },
  { id: 'radio', label: 'Radio', icon: Radio },
  { id: 'search', label: 'Search', icon: Search },
  { id: 'ai', label: 'WaveChord AI', icon: Sparkles },
];

const LIBRARY_NAV: NavItem[] = [
  { id: 'library', label: 'Your Library', icon: Library },
  { id: 'liked', label: 'Liked Songs', icon: Heart },
  { id: 'playlists', label: 'Playlists', icon: ListMusic },
  { id: 'recent', label: 'Recently Played', icon: History },
  { id: 'local', label: 'Local Music', icon: FileAudio },
];

export const Sidebar: React.FC = () => {
  const { activeSection, setActiveSection, user, setAuthModalOpen, currentTrack } = useWaveChord();

  const renderLink = (item: NavItem) => {
    const Icon = item.icon;
    const active = activeSection === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => setActiveSection(item.id)}
        className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors whitespace-nowrap shrink-0 ${
          active
            ? 'bg-zinc-900 dark:bg-white text-white dark:text-zinc-950 shadow-sm'
            : 'text-zinc-600 dark:text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-900/[0.05] dark:hover:bg-white/[0.07]'
        }`}
      >
        <Icon className="w-4 h-4 shrink-0" />
        <span className="truncate">{item.label}</span>
      </button>
    );
  };

  return (
    <aside
      className={`hidden md:flex flex-col w-64 shrink-0 border-r border-zinc-900/[0.06] dark:border-white/[0.07] bg-white/75 dark:bg-[#07070a]/82 backdrop-blur-2xl ${
        currentTrack ? 'pb-24' : 'pb-5'
      }`}
    >
      {/* Brand Wordmark */}
      <div className="px-5 py-5 flex items-center gap-2.5">
        <img
          src="/icon.svg"
          alt="WaveChord"
          className="w-7 h-7 rounded-lg shrink-0"
        />
        <span className="font-display text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-100 whitespace-nowrap">
          WaveChord
        </span>
      </div>

      {/* Navigation Sections */}
      <nav className="flex-1 overflow-y-auto px-3 space-y-6">
        <div className="space-y-1">{PRIMARY_NAV.map(renderLink)}</div>

        <div className="space-y-1">
          <p className="px-3 pb-1 text-xs font-medium text-zinc-400 dark:text-zinc-500">
            Library
          </p>
          {LIBRARY_NAV.map(renderLink)}
        </div>

        <div className="space-y-1 pt-2 border-t border-zinc-900/[0.06] dark:border-white/[0.06]">
          {renderLink({ id: 'settings', label: 'Settings', icon: Settings })}
        </div>
      </nav>

      {/* Bottom Profile & PWA Install */}
      <div className="px-3 pt-3 space-y-2 border-t border-zinc-900/[0.06] dark:border-white/[0.06]">
        <PWAInstallButton compact />

        {user ? (
          <button
            type="button"
            onClick={() => setActiveSection('settings')}
            className="w-full flex items-center gap-2.5 p-2 rounded-xl hover:bg-zinc-900/[0.05] dark:hover:bg-white/[0.07] transition-colors text-left"
          >
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'User'}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover shrink-0"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-zinc-200 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                <UserIcon className="w-4 h-4 text-zinc-500" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-zinc-900 dark:text-zinc-100 truncate">
                {user.displayName || user.email?.split('@')[0]}
              </p>
              <p className="text-[11px] text-zinc-500 truncate">Synced Account</p>
            </div>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="w-full flex items-center justify-center gap-2 rounded-xl wc-card-surface px-3 py-2 text-xs font-semibold text-zinc-800 dark:text-zinc-200 hover:bg-zinc-900/[0.06] dark:hover:bg-white/[0.09] transition-colors"
          >
            <LogIn className="w-3.5 h-3.5" />
            Sign In / Sync
          </button>
        )}
      </div>
    </aside>
  );
};
