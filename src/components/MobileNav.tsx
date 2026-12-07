import React from 'react';
import { motion } from 'motion/react';
import { LayoutGrid, Radio, Search } from 'lucide-react';
import { useWaveChord, type NavSection } from '../context/WaveChordContext';

const HomeGlyph: React.FC<{ className?: string; active?: boolean }> = ({ className, active }) => (
  <svg
    viewBox="0 0 24 24"
    className={className}
    fill={active ? 'currentColor' : 'none'}
    stroke="currentColor"
    strokeWidth={active ? 0 : 1.9}
    aria-hidden="true"
  >
    <path
      strokeLinecap="round"
      strokeLinejoin="round"
      d="M3.5 10.6 12 3.5l8.5 7.1V19a1.8 1.8 0 0 1-1.8 1.8h-4.1v-5.2a1.2 1.2 0 0 0-1.2-1.2h-2.8a1.2 1.2 0 0 0-1.2 1.2v5.2H5.3A1.8 1.8 0 0 1 3.5 19v-8.4Z"
    />
  </svg>
);

const LibraryGlyph: React.FC<{ className?: string; active?: boolean }> = ({ className, active }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
    <rect x="7" y="3.2" width="10" height="1.8" rx="0.9" fill="currentColor" opacity={active ? 0.95 : 0.72} />
    <rect x="5.2" y="6.3" width="13.6" height="1.9" rx="0.95" fill="currentColor" opacity={active ? 0.98 : 0.85} />
    <rect x="3.5" y="9.6" width="17" height="11.4" rx="2.6" fill="currentColor" />
  </svg>
);

const MOBILE_TABS: {
  id: NavSection;
  label: string;
  renderIcon: (active: boolean) => React.ReactNode;
}[] = [
  {
    id: 'home',
    label: 'Home',
    renderIcon: (active) => <HomeGlyph className="w-[21px] h-[21px]" active={active} />,
  },
  {
    id: 'discover',
    label: 'Explore',
    renderIcon: (active) => (
      <LayoutGrid className={`w-[20px] h-[20px] ${active ? 'fill-current' : ''}`} />
    ),
  },
  {
    id: 'radio',
    label: 'Radio',
    renderIcon: () => <Radio className="w-[20px] h-[20px]" />,
  },
  {
    id: 'library',
    label: 'Library',
    renderIcon: (active) => <LibraryGlyph className="w-[20px] h-[20px]" active={active} />,
  },
  {
    id: 'search',
    label: 'Search',
    renderIcon: () => <Search className="w-[20px] h-[20px]" />,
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
