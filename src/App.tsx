import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AccountMenuModal } from './components/AccountMenuModal';
import { AppIcon } from './components/AppIcon';
import { AddToPlaylistModal } from './components/AddToPlaylistModal';
import { AuthModal, YouTubeMusicSignInScreen } from './components/AuthModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MobileFloatingDock } from './components/MobileFloatingDock';
import { NowPlayingOverlay } from './components/NowPlayingOverlay';
import { OfficialVideoModal } from './components/OfficialVideoModal';
import { PlayerBar } from './components/PlayerBar';
import { OfflineIndicator } from './components/PWAInstallButton';
import { Sidebar } from './components/Sidebar';
import { useWaveChord, WaveChordProvider } from './context/WaveChordContext';
import { useKeyboardOpen } from './hooks/useKeyboardOpen';
import { useScrollDirection } from './hooks/useScrollDirection';
import { prefersSystemReducedMotion } from './lib/haptics';
import { DiscoverView } from './views/DiscoverView';
import { HomeView } from './views/HomeView';
import { LibraryView } from './views/LibraryView';
import { SearchView } from './views/SearchView';
import { SettingsView } from './views/SettingsView';
import { WaveChordAiView } from './views/WaveChordAiView';
import { RadioView } from './views/RadioView';
import { AlbumDetailView } from './views/AlbumDetailView';
import { ArtistDetailView } from './views/ArtistDetailView';
import { CategoryDetailView } from './views/CategoryDetailView';

const WaveChordShell: React.FC = () => {
  const {
    activeSection,
    currentTrack,
    user,
    authReady,
    ytMusicStatus,
    setAccountMenuOpen,
    toasts,
    preferences,
    nowPlayingOpen,
  } = useWaveChord();

  const [isMobileScrolled, setIsMobileScrolled] = useState(false);
  const reduceMotion = preferences.reduceMotion || prefersSystemReducedMotion();

  useEffect(() => {
    let rafId = 0;
    const readScroll = () => {
      rafId = 0;
      const y = Math.max(
        window.scrollY || 0,
        window.pageYOffset || 0,
        document.scrollingElement?.scrollTop || 0,
        document.documentElement?.scrollTop || 0
      );
      setIsMobileScrolled((prev) => {
        const next = y > 4;
        return prev === next ? prev : next;
      });
    };
    const onScroll = () => {
      if (rafId) return;
      rafId = window.requestAnimationFrame(readScroll);
    };
    readScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [activeSection]);

  const keyboardOpen = useKeyboardOpen();
  const compactChrome = useScrollDirection(activeSection, nowPlayingOpen, keyboardOpen);

  if (!authReady) {
    return (
      <div className="min-h-screen w-full bg-white dark:bg-black text-zinc-950 dark:text-white flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-2 border-zinc-400/30 border-t-zinc-900 dark:border-t-white animate-spin" />
      </div>
    );
  }

  if (!user) {
    return <YouTubeMusicSignInScreen />;
  }

  const renderView = () => {
    switch (activeSection) {
      case 'home':
        return <HomeView />;
      case 'search':
        return <SearchView />;
      case 'discover':
        return <DiscoverView />;
      case 'radio':
        return <RadioView />;
      case 'library':
        return <LibraryView initialTab="overview" />;
      case 'liked':
        return <LibraryView initialTab="liked" />;
      case 'playlists':
        return <LibraryView initialTab="playlists" />;
      case 'recent':
        return <LibraryView initialTab="recent" />;
      case 'local':
        return <LibraryView initialTab="local" />;
      case 'ai':
        return <WaveChordAiView />;
      case 'settings':
        return <SettingsView />;
      case 'album':
        return <AlbumDetailView />;
      case 'artist':
        return <ArtistDetailView />;
      case 'category':
        return <CategoryDetailView />;
      default:
        return <HomeView />;
    }
  };

  const isExplorePureBlack =
    activeSection === 'home' ||
    activeSection === 'discover' ||
    activeSection === 'category' ||
    activeSection === 'radio' ||
    activeSection === 'library' ||
    activeSection === 'liked' ||
    activeSection === 'playlists' ||
    activeSection === 'recent' ||
    activeSection === 'local' ||
    activeSection === 'search' ||
    activeSection === 'settings';

  const usesShellFrozenGlass = activeSection === 'home' || activeSection === 'ai';

  return (
    <div
      className={`min-h-screen flex overflow-x-clip transition-colors duration-200 ${
        isExplorePureBlack
          ? 'bg-white dark:bg-black text-zinc-950 dark:text-white'
          : 'bg-white dark:bg-black text-zinc-950 dark:text-zinc-100'
      }`}
    >
      <Sidebar />

      <div
        className={`flex-1 flex flex-col min-w-0 min-h-screen ${
          activeSection === 'artist' || activeSection === 'album'
            ? ''
            : 'bg-white dark:bg-black text-zinc-950 dark:text-white'
        }`}
      >
        {/* Mobile Progressive Top Frozen Glass + Single Floating Profile Button (Home & AI views) */}
        {usesShellFrozenGlass && (
          <>
            <div
              aria-hidden="true"
              className={`md:hidden fixed top-0 inset-x-0 z-30 pointer-events-none wc-top-frozen-glass transition-opacity duration-200 ${
                isMobileScrolled ? 'opacity-100' : 'opacity-0'
              }`}
              style={{ height: 'calc(env(safe-area-inset-top, 0px) + 74px)' }}
            />

            <button
              type="button"
              onClick={() => setAccountMenuOpen(true)}
              aria-label="Account menu"
              className="md:hidden fixed z-40 right-4 sm:right-7 w-11 h-11 rounded-full wc-floating-glass-btn flex items-center justify-center text-zinc-900 dark:text-white overflow-hidden"
              style={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
            >
              {user?.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={user.displayName || 'Profile'}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-cover"
                />
              ) : (
                <AppIcon name="account" className="w-[18px] h-[18px] text-zinc-900 dark:text-white/90" />
              )}
            </button>
          </>
        )}

        {/* Scrollable Primary Viewport with dynamic safe-area bottom clearance */}
        <main
          className={
            activeSection === 'artist' || activeSection === 'album' || isExplorePureBlack
              ? `flex-1 w-full min-h-screen ${
                  isExplorePureBlack
                    ? currentTrack
                      ? 'wc-dock-clearance pb-[calc(168px+env(safe-area-inset-bottom,0px))] md:pb-28'
                      : 'wc-dock-clearance pb-[calc(96px+env(safe-area-inset-bottom,0px))] md:pb-12'
                    : ''
                }`
              : `flex-1 w-full max-w-[1360px] mx-auto px-4 sm:px-7 lg:px-10 pt-0 sm:pt-7 ${
                  currentTrack
                    ? 'wc-dock-clearance pb-[calc(172px+env(safe-area-inset-bottom,0px))] md:pb-28'
                    : 'wc-dock-clearance pb-[calc(100px+env(safe-area-inset-bottom,0px))] md:pb-12'
                }`
          }
        >
          <AnimatePresence mode="wait">
            <motion.div
              key={activeSection}
              className="w-full min-w-0"
              initial={reduceMotion ? { opacity: 1 } : isExplorePureBlack ? { opacity: 0 } : { opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduceMotion ? { opacity: 1 } : isExplorePureBlack ? { opacity: 0 } : { opacity: 0, y: -4 }}
              transition={{ duration: reduceMotion ? 0 : 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {renderView()}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Persistent Global Playback Surfaces & Modals */}
      <PlayerBar />
      <MobileFloatingDock compact={compactChrome} hidden={keyboardOpen} />
      <NowPlayingOverlay />
      <OfficialVideoModal />
      <AuthModal />
      <AccountMenuModal />
      <AddToPlaylistModal />
      <OfflineIndicator />

      {/* Toast Feedback Stack */}
      <div
        aria-live="polite"
        className={`fixed ${
          keyboardOpen
            ? 'bottom-4'
            : 'bottom-[calc(154px+env(safe-area-inset-bottom,0px))]'
        } md:bottom-24 right-4 z-[60] flex flex-col gap-2 max-w-sm pointer-events-none transition-[bottom] duration-200`}
      >
        <AnimatePresence initial={false}>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 10, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.96 }}
              transition={{ duration: reduceMotion ? 0.08 : 0.2, ease: [0.16, 1, 0.3, 1] }}
              className={`rounded-2xl border px-4 py-2.5 text-[12.5px] font-medium wc-glass-dialog ${
                t.tone === 'error'
                  ? 'border-rose-500/35 text-rose-700 dark:text-rose-100'
                  : t.tone === 'success'
                  ? 'border-emerald-600/30 dark:border-[#1ed760]/30 text-emerald-700 dark:text-emerald-100'
                  : 'border-black/10 dark:border-white/14 text-zinc-900 dark:text-white'
              }`}
            >
              {t.text}
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </div>
  );
};

export default function App() {
  return (
    <ErrorBoundary>
      <WaveChordProvider>
        <WaveChordShell />
      </WaveChordProvider>
    </ErrorBoundary>
  );
}
