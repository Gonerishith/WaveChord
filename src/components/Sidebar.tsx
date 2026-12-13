import React from 'react';
import { motion } from 'motion/react';
import {
  LogIn,
  Sparkles,
} from 'lucide-react';
import { useWaveChord, type NavSection } from '../context/WaveChordContext';
import { prefersSystemReducedMotion } from '../lib/haptics';
import { AppIcon, type AppIconName } from './AppIcon';
import { useSelectedAppIcon } from '../lib/appIcons';
import { PWAInstallButton } from './PWAInstallButton';

interface NavItem {
  id: NavSection;
  label: string;
  iconName?: AppIconName;
  icon?: React.FC<{ className?: string }>;
}

const PRIMARY_NAV: NavItem[] = [
  { id: 'home', label: 'Home', iconName: 'home' },
  { id: 'discover', label: 'Explore', iconName: 'explore' },
  { id: 'radio', label: 'Radio', iconName: 'radio' },
  { id: 'search', label: 'Search', iconName: 'search' },
  { id: 'ai', label: 'WaveChord AI', icon: Sparkles },
];

const LIBRARY_NAV: NavItem[] = [
  { id: 'library', label: 'Your Library', iconName: 'library' },
  { id: 'liked', label: 'Favorites', iconName: 'favorite' },
  { id: 'playlists', label: 'Playlists', iconName: 'playlist' },
  { id: 'recent', label: 'Recently Played', iconName: 'history' },
  { id: 'local', label: 'Local Music', iconName: 'download' },
];

export const Sidebar: React.FC = () => {
  const { activeSection, setActiveSection, user, setAuthModalOpen, setAccountMenuOpen, currentTrack, preferences } = useWaveChord();
  const reduceMotion = preferences.reduceMotion || prefersSystemReducedMotion();
  const sidebarAppIcon = useSelectedAppIcon(preferences.appIcon);

  const renderLink = (item: NavItem) => {
    const Icon = item.icon;
    const active = activeSection === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => setActiveSection(item.id)}
        className={`relative z-10 w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-[13.5px] transition-colors duration-200 active:scale-[0.98] whitespace-nowrap shrink-0 ${
          active
            ? 'font-semibold text-zinc-950 dark:text-white'
            : 'font-medium text-zinc-600 dark:text-zinc-400 hover:text-zinc-950 dark:hover:text-white hover:bg-black/[0.04] dark:hover:bg-white/[0.06]'
        }`}
      >
        {active && (
          <motion.span
            layoutId="wc-sidebar-active-pill"
            transition={
              reduceMotion
                ? { duration: 0.04 }
                : { type: 'spring', stiffness: 440, damping: 34, mass: 0.78 }
            }
            className="absolute inset-0 rounded-2xl wc-liquid-resting-bubble -z-10"
          />
        )}
        {item.iconName ? (
          <AppIcon name={item.iconName} filled={active} className={`w-[17px] h-[17px] shrink-0 ${active ? 'wc-accent-text' : ''}`} />
        ) : Icon ? (
          <Icon className={`w-[17px] h-[17px] shrink-0 ${active ? 'wc-accent-text' : ''}`} />
        ) : null}
        <span className="truncate">{item.label}</span>
      </button>
    );
  };

  return (
    <aside
      className={`hidden md:flex flex-col w-64 shrink-0 sticky top-0 h-screen wc-glass-sidebar z-30 ${
        currentTrack ? 'pb-5' : 'pb-5'
      }`}
    >
      {/* Brand Wordmark */}
      <div className="px-5 pt-6 pb-5 flex items-center gap-2.5">
        <img
          src={sidebarAppIcon.img}
          alt="WaveChord"
          className="w-7 h-7 rounded-xl shrink-0 shadow-sm object-contain ring-1 ring-black/[0.08] dark:ring-white/[0.14]"
        />
        <span className="font-display text-lg font-bold tracking-tight text-zinc-950 dark:text-white whitespace-nowrap">
          WaveChord
        </span>
      </div>

      {/* Navigation Sections */}
      <nav className="flex-1 overflow-y-auto px-3 space-y-6">
        <div className="space-y-1">{PRIMARY_NAV.map(renderLink)}</div>

        <div className="space-y-1">
          <p className="px-3.5 pb-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-zinc-400 dark:text-zinc-500">
            Library
          </p>
          {LIBRARY_NAV.map(renderLink)}
        </div>

        <div className="space-y-1 pt-3">
          <div className="h-px mb-2 mx-2 bg-gradient-to-r from-transparent via-black/[0.07] dark:via-white/[0.09] to-transparent" />
          {renderLink({ id: 'settings', label: 'Settings', iconName: 'settings' })}
        </div>
      </nav>

      {/* Bottom Profile & PWA Install */}
      <div className="px-3 pt-3 space-y-2">
        <div className="h-px mb-2 mx-2 bg-gradient-to-r from-transparent via-black/[0.07] dark:via-white/[0.09] to-transparent" />
        <PWAInstallButton compact />

        {user ? (
          <button
            type="button"
            onClick={() => setAccountMenuOpen(true)}
            className="w-full flex items-center gap-2.5 p-2 rounded-2xl hover:bg-black/[0.045] dark:hover:bg-white/[0.07] active:scale-[0.985] transition-all text-left"
          >
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={user.displayName || 'User'}
                referrerPolicy="no-referrer"
                className="w-8 h-8 rounded-full object-cover shrink-0 ring-1 ring-black/[0.08] dark:ring-white/[0.15]"
              />
            ) : (
              <div className="w-8 h-8 rounded-full bg-black/[0.06] dark:bg-white/[0.10] flex items-center justify-center shrink-0">
                <AppIcon name="account" className="w-4 h-4 text-zinc-600 dark:text-zinc-300" />
              </div>
            )}
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-zinc-950 dark:text-white truncate">
                {user.displayName || 'WaveChord Account'}
              </p>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400 truncate">
                {user.email || 'Google Account'}
              </p>
            </div>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="w-full flex items-center justify-center gap-2 rounded-2xl wc-glass-control px-3 py-2.5 text-xs font-semibold text-zinc-900 dark:text-zinc-100 active:scale-[0.98] transition-all"
          >
            <LogIn className="w-3.5 h-3.5" />
            Sign in with Google
          </button>
        )}
      </div>
    </aside>
  );
};
