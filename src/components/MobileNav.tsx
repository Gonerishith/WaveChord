import React from 'react';
import { motion } from 'motion/react';
import { useWaveChord, type NavSection } from '../context/WaveChordContext';
import { AppIcon } from './AppIcon';

const MOBILE_TABS: {
  id: NavSection;
  label: string;
  renderIcon: (active: boolean) => React.ReactNode;
}[] = [
  {
    id: 'home',
    label: 'Home',
    renderIcon: (active) => (
      <AppIcon name="home" active={active} className="w-[21px] h-[21px]" />
    ),
  },
  {
    id: 'discover',
    label: 'Explore',
    renderIcon: (active) => (
      <AppIcon name="explore" active={active} className="w-[20px] h-[20px]" />
    ),
  },
  {
    id: 'radio',
    label: 'Radio',
    renderIcon: (active) => (
      <AppIcon name="radio" active={active} className="w-[20px] h-[20px]" />
    ),
  },
  {
    id: 'library',
    label: 'Library',
    renderIcon: (active) => (
      <AppIcon name="library" active={active} className="w-[20px] h-[20px]" />
    ),
  },
  {
    id: 'search',
    label: 'Search',
    renderIcon: (active) => (
      <AppIcon name="search" active={active} className="w-[20px] h-[20px]" />
    ),
  },
];

interface MobileNavProps {
  compact?: boolean;
}

export const MobileNav: React.FC<MobileNavProps> = ({ compact = false }) => {
  const { activeSection, setActiveSection, preferences } = useWaveChord();
  const reduceMotion = preferences.reduceMotion;

  return (
    <nav
      aria-label="Mobile navigation"
      style={{
        bottom: compact
          ? 'calc(8px + env(safe-area-inset-bottom, 0px))'
          : 'calc(10px + env(safe-area-inset-bottom, 0px))',
      }}
      className={`md:hidden fixed z-40 rounded-full wc-liquid-glass grid grid-cols-5 p-1 transition-[height,left,right] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
        compact ? 'left-7 right-7 h-[48px]' : 'left-3.5 right-3.5 h-[62px]'
      }`}
    >
      {MOBILE_TABS.map((tab) => {
        const isLibSub =
          tab.id === 'library' &&
          ['library', 'liked', 'playlists', 'recent', 'local'].includes(activeSection);
        const active = activeSection === tab.id || isLibSub;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveSection(tab.id)}
            aria-label={tab.label}
            aria-current={active ? 'page' : undefined}
            className={`relative flex flex-col items-center justify-center h-full min-h-[40px] rounded-full transition-colors whitespace-nowrap select-none ${
              active
                ? 'text-zinc-950 dark:text-white'
                : 'text-zinc-500 dark:text-white/65 hover:text-zinc-900 dark:hover:text-white'
            }`}
          >
            {active && (
              <motion.div
                layoutId="wc-mobile-nav-glass-bubble"
                transition={
                  reduceMotion
                    ? { duration: 0.01 }
                    : { type: 'spring', stiffness: 430, damping: 32, mass: 0.82 }
                }
                className="absolute inset-[2px] rounded-full wc-liquid-glass-bubble pointer-events-none"
              />
            )}
            <span className="relative z-10 flex flex-col items-center justify-center">
              {tab.renderIcon(active)}
              <span
                className={`text-[10.5px] leading-none transition-all duration-200 ${
                  compact ? 'opacity-0 h-0 mt-0 overflow-hidden' : 'opacity-100 mt-1'
                } ${active ? 'font-semibold' : 'font-medium'}`}
              >
                {tab.label}
              </span>
            </span>
          </button>
        );
      })}
    </nav>
  );
};
