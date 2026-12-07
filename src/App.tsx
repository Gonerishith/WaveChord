import React from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Play, User as UserIcon } from 'lucide-react';
import { AccountMenuModal } from './components/AccountMenuModal';
import { AddToPlaylistModal } from './components/AddToPlaylistModal';
import { AuthModal } from './components/AuthModal';
import { ErrorBoundary } from './components/ErrorBoundary';
import { MobileFloatingDock } from './components/MobileFloatingDock';
import { NowPlayingOverlay } from './components/NowPlayingOverlay';
import { OfficialVideoModal } from './components/OfficialVideoModal';
import { PlayerBar } from './components/PlayerBar';
import { OfflineIndicator, PWAInstallButton } from './components/PWAInstallButton';
import { Sidebar } from './components/Sidebar';
import { useWaveChord, WaveChordProvider } from './context/WaveChordContext';
import { useScrollDirection } from './hooks/useScrollDirection';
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
    setActiveSection,
    currentTrack,
    user,
    setAuthModalOpen,
    toasts,
    preferences,
    nowPlayingOpen,
  } = useWaveChord();

  const compactChrome = useScrollDirection(
    activeSection,
    preferences.reduceMotion || nowPlayingOpen
  );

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
    activeSection === 'discover' ||
    activeSection === 'category' ||
    activeSection === 'radio' ||
    activeSection === 'library' ||
    activeSection === 'liked' ||
    activeSection === 'playlists' ||
    activeSection === 'recent' ||
    activeSection === 'local' ||
    activeSection === 'search';

  return (
    <div
      className={`min-h-screen flex transition-colors duration-200 ${
        isExplorePureBlack
          ? 'bg-black text-white'
          : 'bg-[#f8f8fa] dark:bg-[#050507] text-zinc-900 dark:text-zinc-100'
      }`}
    >
      <Sidebar />

      <div
        className={`flex-1 flex flex-col min-w-0 min-h-screen ${
          activeSection === 'artist' || activeSection === 'album'
            ? ''
            : isExplorePureBlack
            ? 'bg-black text-white'
            : 'wc-ambient-shell'
        }`}
      >
        {/* Minimal Mobile Top Bar (hidden on tabs with dedicated native headers) */}
        {activeSection !== 'discover' &&
          activeSection !== 'category' &&
          activeSection !== 'radio' &&
          activeSection !== 'library' &&
          activeSection !== 'search' &&
          activeSection !== 'artist' &&
          activeSection !== 'album' && (
            <header className="md:hidden sticky top-0 z-30 flex items-center justify-between gap-3 px-4 h-14 bg-[#f8f8fa]/72 dark:bg-[#050507]/70 backdrop-blur-2xl border-b border-zinc-900/[0.04] dark:border-white/[0.05] transition-colors">
              <div className="flex items-center gap-2.5 min-w-0">
                <button
                  type="button"
                  onClick={() => setActiveSection('home')}
                  aria-label="WaveChord Home"
                  className="flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  <svg
                    viewBox="0 0 28 24"
                    className="w-7 h-6 text-zinc-900 dark:text-white"
                    fill="none"
                    aria-hidden="true"
                  >
                    <rect x="2" y="3" width="24" height="3.2" rx="1.6" fill="currentColor" opacity="0.5" />
                    <rect x="0" y="9" width="28" height="3.6" rx="1.8" fill="currentColor" opacity="0.82" />
                    <rect x="3" y="15.5" width="22" height="3.8" rx="1.9" fill="currentColor" />
                  </svg>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveSection('ai')}
                  className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/12 dark:bg-rose-500/18 border border-rose-500/30 px-3 py-1.5 text-[11px] font-bold tracking-wide text-rose-600 dark:text-rose-400 hover:bg-rose-500/25 transition-colors whitespace-nowrap shrink-0"
                >
                  <span>AI MIX</span>
                  <Play className="w-2.5 h-2.5 fill-current" />
                </button>
              </div>

              <div className="flex items-center gap-2">
                <PWAInstallButton compact />
                <button
                  type="button"
                  onClick={() => (user ? setActiveSection('settings') : setAuthModalOpen(true))}
                  aria-label={user ? 'Account settings' : 'Sign in'}
                  className="w-9 h-9 rounded-full bg-zinc-900/[0.06] dark:bg-white/[0.09] border border-zinc-900/10 dark:border-white/14 backdrop-blur-md flex items-center justify-center text-zinc-700 dark:text-zinc-200 overflow-hidden shrink-0"
                >
                  {user?.photoURL ? (
                    <img
                      src={user.photoURL}
                      alt={user.displayName || 'Profile'}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <UserIcon className="w-4 h-4" />
                  )}
                </button>
              </div>
            </header>
          )}

        {/* Scrollable Primary Viewport with dynamic safe-area bottom clearance */}
        <main
          className={
            activeSection === 'artist' || activeSection === 'album' || isExplorePureBlack
              ? `flex-1 w-full min-h-screen ${
                  isExplorePureBlack
                    ? currentTrack
                      ? 'pb-[calc(168px+env(safe-area-inset-bottom,0px))] md:pb-28'
                      : 'pb-[calc(96px+env(safe-area-inset-bottom,0px))] md:pb-12'
                    : ''
                }`
              : `flex-1 w-full max-w-[1360px] mx-auto px-4 sm:px-7 lg:px-10 pt-2 sm:pt-7 ${
                  currentTrack
                    ? 'pb-[calc(172px+env(safe-area-inset-bottom,0px))] md:pb-28'
                    : 'pb-[calc(100px+env(safe-area-inset-bottom,0px))] md:pb-12'
                }`
          }
        >
          <AnimatePresence mode="wait">
            <motion.div
              key={activeSection}
              initial={isExplorePureBlack ? { opacity: 0 } : { opacity: 0, y: 6 }}
              animate={isExplorePureBlack ? { opacity: 1 } : { opacity: 1, y: 0 }}
              exit={isExplorePureBlack ? { opacity: 0 } : { opacity: 0, y: -4 }}
              transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
            >
              {renderView()}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Persistent Global Playback Surfaces & Modals */}
      <PlayerBar />
      <MobileFloatingDock compact={compactChrome} />
      <NowPlayingOverlay />
      <OfficialVideoModal />
      <AuthModal />
      <AccountMenuModal />
      <AddToPlaylistModal />
      <OfflineIndicator />

      {/* Toast Feedback Stack */}
      {toasts.length > 0 && (
        <div
          aria-live="polite"
          className="fixed bottom-[calc(154px+env(safe-area-inset-bottom,0px))] md:bottom-24 right-4 z-[60] flex flex-col gap-2 max-w-sm pointer-events-none"
        >
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`rounded-2xl border px-4 py-2.5 text-xs font-medium wc-glass-sheet ${
                t.tone === 'error'
                  ? 'border-rose-500/35 bg-rose-950/85 text-rose-100'
                  : t.tone === 'success'
                  ? 'border-emerald-500/30 bg-zinc-950/85 text-emerald-200'
                  : 'border-white/14 bg-zinc-950/85 text-zinc-100'
              }`}
            >
              {t.text}
            </div>
          ))}
        </div>
      )}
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
