import React, { useEffect, useRef, useState } from 'react';
import { Check, RefreshCw, Search, X } from 'lucide-react';
import { useWaveChord } from '../../context/WaveChordContext';
import { AppIcon } from '../AppIcon';
import type { LibraryTrackSortKey } from '../../lib/localAudioMetadata';

export interface SortOptionItem {
  id: LibraryTrackSortKey;
  label: string;
}

interface LibraryTopHeaderProps {
  onBack: () => void;
  backLabel?: string;
  isScrolled: boolean;
  showSearch?: boolean;
  searchOpen?: boolean;
  onToggleSearch?: () => void;
  searchQuery?: string;
  onSearchQueryChange?: (value: string) => void;
  searchPlaceholder?: string;
  sortOptions?: SortOptionItem[];
  sortBy?: LibraryTrackSortKey;
  onSortChange?: (next: LibraryTrackSortKey) => void;
  onRefresh?: () => void;
  refreshing?: boolean;
  refreshLabel?: string;
}

const DescendingSortIcon: React.FC<{ className?: string }> = ({ className = 'w-5 h-5' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.1"
    strokeLinecap="round"
    aria-hidden="true"
    className={className}
  >
    <line x1="4" y1="6.5" x2="20" y2="6.5" />
    <line x1="4" y1="12" x2="15" y2="12" />
    <line x1="4" y1="17.5" x2="10" y2="17.5" />
  </svg>
);

export const LibraryTopHeader: React.FC<LibraryTopHeaderProps> = ({
  onBack,
  backLabel = 'Back to Library',
  isScrolled,
  showSearch = false,
  searchOpen = false,
  onToggleSearch,
  searchQuery = '',
  onSearchQueryChange,
  searchPlaceholder = 'Search songs or artists...',
  sortOptions,
  sortBy,
  onSortChange,
  onRefresh,
  refreshing = false,
  refreshLabel = 'Refresh',
}) => {
  const { user, setAccountMenuOpen } = useWaveChord();
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const sortPopoverRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!sortMenuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (sortPopoverRef.current && !sortPopoverRef.current.contains(e.target as Node)) {
        setSortMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSortMenuOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [sortMenuOpen]);

  useEffect(() => {
    if (searchOpen) {
      const id = window.setTimeout(() => searchInputRef.current?.focus(), 40);
      return () => window.clearTimeout(id);
    }
  }, [searchOpen]);

  const hasSort = Boolean(sortOptions && sortOptions.length > 0 && onSortChange);

  return (
    <>
      {/* Progressive frozen top blur surface */}
      <div
        aria-hidden="true"
        className={`fixed top-0 inset-x-0 md:left-64 z-30 pointer-events-none wc-explore-top-blur transition-opacity duration-200 ${
          isScrolled || searchOpen ? 'opacity-100' : 'opacity-0'
        }`}
        style={{ height: 'calc(env(safe-area-inset-top, 0px) + 74px)' }}
      />

      {/* Floating top navigation controls */}
      <div
        className="fixed top-0 inset-x-0 md:left-64 z-40 pointer-events-none"
        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
      >
        <div className="max-w-[1360px] mx-auto px-5 sm:px-7 lg:px-10 flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label={backLabel}
            className="pointer-events-auto w-11 h-11 rounded-full wc-floating-glass-btn flex items-center justify-center text-zinc-950 dark:text-white transition-transform active:scale-95"
          >
            <AppIcon name="back" className="w-5 h-5" />
          </button>

          <div ref={sortPopoverRef} className="relative pointer-events-auto">
            <div className="flex items-center gap-0.5 rounded-full wc-floating-glass-btn p-1">
              {showSearch && onToggleSearch && (
                <button
                  type="button"
                  onClick={onToggleSearch}
                  aria-label={searchOpen ? 'Close search' : 'Search tracks'}
                  aria-expanded={searchOpen}
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                    searchOpen
                      ? 'bg-zinc-950 text-white dark:bg-white dark:text-black'
                      : 'text-zinc-900 dark:text-white hover:bg-black/[0.06] dark:hover:bg-white/15'
                  }`}
                >
                  <Search className="w-[18px] h-[18px]" />
                </button>
              )}

              {hasSort && (
                <button
                  type="button"
                  onClick={() => setSortMenuOpen((prev) => !prev)}
                  aria-label="Sort tracks"
                  aria-expanded={sortMenuOpen}
                  className={`w-10 h-10 rounded-full flex items-center justify-center transition-colors ${
                    sortMenuOpen
                      ? 'bg-black/[0.09] dark:bg-white/20 text-zinc-950 dark:text-white'
                      : 'text-zinc-900 dark:text-white hover:bg-black/[0.06] dark:hover:bg-white/15'
                  }`}
                >
                  <DescendingSortIcon className="w-[19px] h-[19px]" />
                </button>
              )}

              {onRefresh && (
                <button
                  type="button"
                  onClick={onRefresh}
                  disabled={refreshing}
                  aria-label={refreshLabel}
                  className="w-10 h-10 rounded-full flex items-center justify-center text-zinc-900 dark:text-white hover:bg-black/[0.06] dark:hover:bg-white/15 transition-colors disabled:opacity-50"
                >
                  <RefreshCw className={`w-[17px] h-[17px] ${refreshing ? 'animate-spin' : ''}`} />
                </button>
              )}

              <button
                type="button"
                onClick={() => setAccountMenuOpen(true)}
                aria-label="Account menu"
                className="w-10 h-10 rounded-full bg-zinc-200 dark:bg-zinc-900 border border-black/15 dark:border-white/20 flex items-center justify-center text-zinc-900 dark:text-white overflow-hidden transition-transform active:scale-95"
              >
                {user?.photoURL ? (
                  <img
                    src={user.photoURL}
                    alt={user.displayName || 'Profile'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <AppIcon name="account" className="w-[17px] h-[17px] text-zinc-900 dark:text-white/90" />
                )}
              </button>
            </div>

            {sortMenuOpen && hasSort && sortOptions && onSortChange && (
              <div
                role="menu"
                aria-label="Sort options"
                className="absolute right-0 mt-2 w-48 rounded-[20px] wc-glass-menu py-1.5 z-50"
              >
                <p className="px-3.5 py-1.5 text-[11px] font-semibold tracking-wider uppercase text-zinc-500 dark:text-zinc-400">
                  Sort by
                </p>
                {sortOptions.map((opt) => {
                  const active = sortBy === opt.id;
                  return (
                    <button
                      key={opt.id}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      onClick={() => {
                        onSortChange(opt.id);
                        setSortMenuOpen(false);
                      }}
                      className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 text-left text-[13.5px] font-medium text-zinc-900 dark:text-zinc-100 hover:bg-black/[0.05] dark:hover:bg-white/[0.09] transition-colors"
                    >
                      <span>{opt.label}</span>
                      {active && <Check className="w-4 h-4 wc-accent-text shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Inline expandable search bar when active */}
        {showSearch && searchOpen && onSearchQueryChange && (
          <div className="max-w-[1360px] mx-auto px-5 sm:px-7 lg:px-10 mt-2.5 pointer-events-auto">
            <div className="flex items-center gap-2 rounded-full wc-glass-input px-4 min-h-[44px] shadow-md">
              <Search className="w-4 h-4 text-zinc-500 dark:text-zinc-400 shrink-0" />
              <input
                ref={searchInputRef}
                type="search"
                value={searchQuery}
                onChange={(e) => onSearchQueryChange(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    onSearchQueryChange('');
                    onToggleSearch?.();
                  }
                }}
                placeholder={searchPlaceholder}
                aria-label={searchPlaceholder}
                className="flex-1 bg-transparent py-2 text-sm text-zinc-950 dark:text-white placeholder:text-zinc-500 dark:placeholder:text-zinc-400 focus:outline-none min-w-0"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchQueryChange('')}
                  aria-label="Clear search query"
                  className="w-8 h-8 rounded-full flex items-center justify-center text-zinc-500 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
};
