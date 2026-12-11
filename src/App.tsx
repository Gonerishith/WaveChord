import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AccountMenuModal } from './components/AccountMenuModal';
import { AppIcon } from './components/AppIcon';
import { AddToPlaylistModal } from './components/AddToPlaylistModal';
import { AuthModal, YouTubeMusicSignInScreen } from './components/AuthModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LiquidGlassOpticalDefs } from './components/LiquidGlassOpticalDefs';
import { MobileFloatingDock } from './components/MobileFloatingDock';
import { NowPlayingOverlay } from './components/NowPlayingOverlay';
import { OfficialVideoModal } from './components/OfficialVideoModal';
import { PlayerBar } from './components/PlayerBar';
import { OfflineIndicator } from './components/PWAInstallButton';
import { PlaylistContextMenuOverlay } from './components/playlist/PlaylistContextMenuOverlay';
import { Sidebar } from './components/Sidebar';
import { PlaylistMenuProvider } from './context/PlaylistMenuContext';
import { useWaveChord, WaveChordProvider } from './context/WaveChordContext';
import { useKeyboardOpen } from './hooks/useKeyboardOpen';
import { useScrollDirection } from './hooks/useScrollDirection';
import { prefersSystemReducedMotion, triggerHaptic } from './lib/haptics';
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
    spotifyStatus,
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
      <div className="min-h-screen w-full wc-canvas-bg text-zinc-950 dark:text-white flex items-center justify-center">
        <div className="w-14 h-14 rounded-full wc-liquid-glass wc-liquid-rim flex items-center justify-center">
          <div className="w-6 h-6 rounded-full border-2 border-zinc-400/35 border-t-zinc-900 dark:border-t-white animate-spin" />
        </div>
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
      className={`min-h-screen flex overflow-x-clip transition-colors duration-300 wc-canvas-bg ${
        isExplorePureBlack
          ? 'text-zinc-950 dark:text-white'
          : 'text-zinc-950 dark:text-zinc-100'
      }`}
    >
      <Sidebar />

      <div
        className={`flex-1 flex flex-col min-w-0 min-h-screen ${
          activeSection === 'artist' || activeSection === 'album'
            ? ''
            : 'text-zinc-950 dark:text-white'
        }`}
      >
        {/* Persistent Floating Top-Right Circular Liquid Glass Profile Picture (Home & mobile AI) */}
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
              onClick={() => {
                triggerHaptic('selection');
                setAccountMenuOpen(true);
              }}
              aria-label="Account menu"
              className={`${
                activeSection === 'ai' ? 'md:hidden ' : ''
              }fixed z-40 right-4 sm:right-7 lg:right-10 w-11 h-11 rounded-full wc-floating-glass-btn wc-liquid-refract-circle wc-liquid-rim p-[3px] flex items-center justify-center text-zinc-900 dark:text-white active:scale-95 transition-transform`}
              style={{ top: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
            >
              {user?.photoURL || ytMusicStatus?.activeProfile?.avatarUrl || spotifyStatus?.profile?.avatarUrl ? (
                <img
                  src={
                    user?.photoURL ||
                    ytMusicStatus?.activeProfile?.avatarUrl ||
                    spotifyStatus?.profile?.avatarUrl
                  }
                  alt={user?.displayName || ytMusicStatus?.activeProfile?.name || 'Profile'}
                  referrerPolicy="no-referrer"
                  className="w-full h-full rounded-full object-cover block"
                />
              ) : (
                <span className="w-full h-full rounded-full flex items-center justify-center bg-black/[0.06] dark:bg-white/[0.1]">
                  <AppIcon name="account" className="w-[18px] h-[18px] text-zinc-900 dark:text-white/90" />
                </span>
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
                      ? 'wc-dock-clearance pb-[calc(168px+env(safe-area-inset-bottom,0px))] md:pb-32'
                      : 'wc-dock-clearance pb-[calc(96px+env(safe-area-inset-bottom,0px))] md:pb-12'
                    : ''
                }`
              : `flex-1 w-full max-w-[1360px] mx-auto px-4 sm:px-7 lg:px-10 pt-0 sm:pt-7 ${
                  currentTrack
                    ? 'wc-dock-clearance pb-[calc(172px+env(safe-area-inset-bottom,0px))] md:pb-32'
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
              transition={{ duration: reduceMotion ? 0 : 0.18, ease: [0.22, 1, 0.36, 1] }}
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
      <PlaylistContextMenuOverlay />
      <OfflineIndicator />

      {/* Liquid Glass Toast Feedback Stack */}
      <div
        aria-live="polite"
        className={`fixed ${
          keyboardOpen
            ? 'bottom-4'
            : 'bottom-[calc(154px+env(safe-area-inset-bottom,0px))]'
        } md:bottom-28 right-4 z-[60] flex flex-col gap-2 max-w-sm pointer-events-none transition-[bottom] duration-200`}
      >
        <AnimatePresence initial={false}>
          {toasts.map((t) => (
            <motion.div
              key={t.id}
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 12, scale: 0.94 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6, scale: 0.96 }}
              transition={
                reduceMotion
                  ? { duration: 0.08 }
                  : { type: 'spring', stiffness: 420, damping: 32, mass: 0.8 }
              }
              className={`relative rounded-[20px] px-4 py-2.5 text-[12.5px] font-medium wc-glass-toast wc-liquid-refract-pill wc-liquid-rim ${
                t.tone === 'error'
                  ? 'text-rose-700 dark:text-rose-200 ring-1 ring-inset ring-rose-500/25'
                  : t.tone === 'success'
                  ? 'text-emerald-700 dark:text-emerald-200 ring-1 ring-inset ring-emerald-500/25'
                  : 'text-zinc-900 dark:text-white'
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
        <PlaylistMenuProvider>
          <LiquidGlassOpticalDefs />
          <WaveChordShell />
        </PlaylistMenuProvider>
      </WaveChordProvider>
    </ErrorBoundary>
  );
}
