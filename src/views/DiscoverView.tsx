import React, { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { AppIcon } from '../components/AppIcon';
import { useWaveChord } from '../context/WaveChordContext';
import type { ExploreCategory } from '../types/music';

interface CategoryCardProps {
  category: ExploreCategory;
  onSelect: (category: ExploreCategory) => void;
}

const CategoryCard: React.FC<CategoryCardProps> = ({ category, onSelect }) => {
  const [imgFailed, setImgFailed] = useState(false);
  const showArtwork = Boolean(category.artwork) && !imgFailed;

  return (
    <button
      type="button"
      onClick={() => onSelect(category)}
      aria-label={category.title}
      className="group relative w-full aspect-[1.72/1] rounded-[18px] sm:rounded-[20px] overflow-hidden text-left select-none ring-1 ring-inset ring-white/18 shadow-[0_10px_24px_-12px_rgba(0,0,0,0.32)] transition-transform duration-150 active:scale-[0.97] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-zinc-900 dark:focus-visible:outline-white"
      style={{ backgroundColor: category.color }}
    >
      {/* Left ~28% strong category color panel */}
      <div
        aria-hidden="true"
        className="absolute inset-y-0 left-0 w-[29%]"
        style={{ backgroundColor: category.color }}
      />

      {/* Right ~72% real provider artwork with matching monochromatic category tint */}
      <div
        aria-hidden="true"
        className="absolute inset-y-0 left-[28%] right-0 overflow-hidden"
        style={{ backgroundColor: category.color }}
      >
        {showArtwork && (
          <img
            src={category.artwork}
            alt=""
            loading="lazy"
            decoding="async"
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover object-center grayscale contrast-[1.15] brightness-[0.88] group-hover:scale-[1.04] transition-transform duration-500"
          />
        )}

        {/* Monochromatic tint stack matching BitChord card colorization */}
        <div
          className="absolute inset-0 mix-blend-multiply opacity-[0.68]"
          style={{ backgroundColor: category.color }}
        />
        <div
          className="absolute inset-0 mix-blend-color opacity-[0.95]"
          style={{ backgroundColor: category.color }}
        />
        <div
          className="absolute inset-0 opacity-[0.22]"
          style={{ backgroundColor: category.color }}
        />

        {/* Subtle feather across the 28% panel seam */}
        <div
          className="absolute inset-y-0 left-0 w-[24%] pointer-events-none"
          style={{
            background: `linear-gradient(90deg, ${category.color} 0%, ${category.color}b8 28%, transparent 100%)`,
          }}
        />
      </div>

      {/* Top-left subtle contrast protection over light hues */}
      <div
        aria-hidden="true"
        className="absolute inset-0 pointer-events-none"
        style={{
          background:
            'linear-gradient(155deg, rgba(0,0,0,0.22) 0%, rgba(0,0,0,0.06) 44%, transparent 72%)',
        }}
      />

      {/* Bold white category label above artwork layer */}
      <div className="relative z-10 p-3 sm:p-3.5 pr-2.5">
        <span className="block font-display text-[15px] sm:text-[15.5px] font-bold leading-[1.18] tracking-[-0.015em] text-white [text-shadow:0_1px_4px_rgba(0,0,0,0.45)] line-clamp-2">
          {category.title}
        </span>
      </div>
    </button>
  );
};

export const DiscoverView: React.FC = () => {
  const {
    user,
    setActiveSection,
    setAuthModalOpen,
    setAccountMenuOpen,
    exploreCategories,
    exploreCategoriesLoading,
    refreshExploreCategories,
    navigateToCategory,
    exploreScrollTopRef,
  } = useWaveChord();

  const [isScrolled, setIsScrolled] = useState(false);

  // Restore previous Explore scroll position when navigating back from a category
  useEffect(() => {
    const savedTop = exploreScrollTopRef.current;
    if (savedTop > 0 && exploreCategories.length > 0) {
      const raf = window.requestAnimationFrame(() => {
        window.scrollTo({ top: savedTop, behavior: 'auto' });
        exploreScrollTopRef.current = 0;
        setIsScrolled(savedTop > 4);
      });
      return () => window.cancelAnimationFrame(raf);
    }
  }, [exploreCategories.length, exploreScrollTopRef]);

  // Progressive transparent top blur activation
  useEffect(() => {
    let rafId = 0;
    const readScroll = () => {
      rafId = 0;
      const next = (window.scrollY || window.pageYOffset || 0) > 4;
      setIsScrolled((prev) => (prev === next ? prev : next));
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
  }, []);

  const showSkeleton = exploreCategories.length === 0 && exploreCategoriesLoading;

  return (
    <div className="wc-canvas-bg text-zinc-950 dark:text-white min-h-screen">
      {/* Progressive transparent top blur surface (masked fade, zero hard border) */}
      <div
        aria-hidden="true"
        className={`fixed top-0 inset-x-0 md:left-64 z-30 pointer-events-none wc-explore-top-blur transition-opacity duration-200 ${
          isScrolled ? 'opacity-100' : 'opacity-0'
        }`}
        style={{ height: 'calc(env(safe-area-inset-top, 0px) + 74px)' }}
      />

      {/* Floating circular user profile button at top-right */}
      <button
        type="button"
        onClick={() => setAccountMenuOpen(true)}
        aria-label="Account menu"
        className="fixed z-40 right-4 sm:right-7 lg:right-10 w-11 h-11 rounded-full wc-floating-glass-btn flex items-center justify-center text-zinc-900 dark:text-white overflow-hidden"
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

      {/* Main Explore Container (16px mobile horizontal padding) */}
      <div className="w-full max-w-[1360px] mx-auto px-4 sm:px-7 lg:px-10">
        {/* Scrollable Bold Explore Heading */}
        <header
          className="pb-4 pr-14"
          style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 18px)' }}
        >
          <h1 className="font-display text-[36px] sm:text-[38px] font-extrabold tracking-[-0.025em] leading-[1.08] text-zinc-950 dark:text-white">
            Explore
          </h1>
        </header>

        {/* Clean 2-Column BitChord Category Grid (12px spacing) */}
        <section aria-label="Music categories" className="pb-4">
          {showSkeleton ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {Array.from({ length: 16 }).map((_, idx) => (
                <div
                  key={idx}
                  className="w-full aspect-[1.72/1] rounded-[18px] sm:rounded-[20px] wc-glass-skeleton"
                />
              ))}
            </div>
          ) : exploreCategories.length > 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3">
              {exploreCategories.map((category) => (
                <CategoryCard
                  key={category.id}
                  category={category}
                  onSelect={navigateToCategory}
                />
              ))}
            </div>
          ) : (
            <div className="py-16 px-6 rounded-[24px] wc-glass-group flex flex-col items-center justify-center text-center gap-4">
              <p className="text-sm text-zinc-600 dark:text-zinc-400">
                Could not load categories from music providers right now.
              </p>
              <button
                type="button"
                onClick={() => void refreshExploreCategories(true)}
                className="inline-flex items-center gap-2 rounded-full bg-zinc-900 text-white dark:bg-white dark:text-black px-5 py-2.5 text-xs font-bold hover:bg-zinc-800 dark:hover:bg-zinc-200 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                Retry
              </button>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
