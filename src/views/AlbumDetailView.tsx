import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Info,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { AppIcon } from '../components/AppIcon';
import { Artwork } from '../components/Artwork';
import { formatTime } from '../components/TrackRow';
import type { AlbumSummary, Track } from '../types/music';
import {
  extractArtworkPalette,
  getCachedArtworkPalette,
  NEUTRAL_ARTWORK_PALETTE,
  rgbToHex,
  type DynamicPalette,
} from '../lib/colorExtract';
import { computeAtmosphericPalette, HERO_DISSOLVE_MASK_GRADIENT } from '../lib/blending';
import { AtmosphericBackdrop } from '../components/AtmosphericBackdrop';
import { AutoMarqueeText } from '../components/AutoMarqueeText';
import { SongOptionsMenu } from '../components/SongOptionsMenu';

type AlbumDetailsData = AlbumSummary & {
  duration: number;
  tracks: Track[];
  type?: string;
};

type SortMode = 'default' | 'title' | 'duration';

function upgradeArtworkResolution(url?: string): string {
  if (!url) return '';
  let upgraded = url;
  // iTunes / Apple CDN high-resolution artwork
  upgraded = upgraded.replace(/\/\d+x\d+bb\.(jpg|jpeg|png|webp)/i, '/1200x1200bb.$1');
  // JioSaavn high-resolution artwork
  upgraded = upgraded.replace(/-(50x50|150x150)\.(jpg|jpeg|png|webp)/i, '-500x500.$2');
  // Deezer CDN high-resolution artwork
  upgraded = upgraded.replace(/\/(250x250|500x500)-/i, '/1000x1000-');
  return upgraded;
}

function formatTotalDuration(totalSeconds: number): string {
  if (!totalSeconds || totalSeconds <= 0) return '';
  const totalMins = Math.round(totalSeconds / 60);
  if (totalMins < 1) return `${Math.round(totalSeconds)} sec`;
  if (totalMins >= 60) {
    const hours = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    return mins > 0 ? `${hours} hr ${mins} min` : `${hours} hr`;
  }
  return `${totalMins} min`;
}



export const AlbumDetailView: React.FC = () => {
  const {
    selectedAlbum,
    setActiveSection,
    playTrack,
    currentTrack,
    isPlaying,
    togglePlayPause,
    addToQueue,
    isTrackLiked,
    toggleLikeTrack,
    setPlaylistModalTrack,
    isAlbumSaved,
    toggleSaveAlbum,
    navigateToArtist,
    downloadAlbumForOffline,
    preferences,
    pushToast,
  } = useWaveChord();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [albumData, setAlbumData] = useState<AlbumDetailsData | null>(null);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [bgPalette, setBgPalette] = useState<DynamicPalette>(NEUTRAL_ARTWORK_PALETTE);
  const [sortMode, setSortMode] = useState<SortMode>('default');
  const [useFallbackArt, setUseFallbackArt] = useState(false);
  const [heroImgFailed, setHeroImgFailed] = useState(false);

  const [scrollY, setScrollY] = useState(0);
  const [infoSheetOpen, setInfoSheetOpen] = useState(false);
  const [albumMenuOpen, setAlbumMenuOpen] = useState(false);
  const [actionTrackState, setActionTrackState] = useState<{
    track: Track;
    anchorY: number | null;
  } | null>(null);

  const rafRef = useRef<number | null>(null);
  const paletteRequestIdRef = useRef(0);

  // Reset scroll & local UI state when switching albums so old album cover/colors never bleed into the new page
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    setAlbumData(null);
    setTracks([]);
    setSortMode('default');
    setInfoSheetOpen(false);
    setAlbumMenuOpen(false);
    setActionTrackState(null);
    setUseFallbackArt(false);
    setHeroImgFailed(false);
  }, [selectedAlbum?.title, selectedAlbum?.artist]);

  // Smooth scroll listener for sticky top bar transition & subtle hero parallax
  useEffect(() => {
    const onScroll = () => {
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        setScrollY(window.scrollY || 0);
        rafRef.current = null;
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafRef.current !== null) window.cancelAnimationFrame(rafRef.current);
    };
  }, []);

  // Fetch genuine album details (with stale-request cancellation)
  useEffect(() => {
    let active = true;
    if (!selectedAlbum) {
      setActiveSection('home');
      return;
    }

    (async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({
          title: selectedAlbum.title,
          artist: selectedAlbum.artist,
        });
        const res = await fetch(`/api/album?${params.toString()}`);
        if (!res.ok) throw new Error('Unable to retrieve album details.');
        const data = await res.json();
        if (!active) return;

        const resolvedTracks = Array.isArray(data.tracks) ? data.tracks : [];
        const resolvedAlbum: AlbumDetailsData = data.album || {
          id: `alb_${selectedAlbum.title.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
          provider: 'saavn',
          title: selectedAlbum.title,
          artist: selectedAlbum.artist,
          artwork: selectedAlbum.artwork || resolvedTracks[0]?.artwork || '',
          duration: resolvedTracks.reduce((acc: number, t: Track) => acc + (t.duration || 0), 0),
          trackCount: resolvedTracks.length,
          type: resolvedTracks.length > 1 ? 'Album' : 'Single',
          tracks: resolvedTracks,
        };

        setAlbumData(resolvedAlbum);
        setTracks(resolvedTracks);
      } catch (err) {
        if (active) setError(err instanceof Error ? err.message : 'Failed to load album.');
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [selectedAlbum, setActiveSection]);

  const sortedTracks = useMemo(() => {
    const copy = [...tracks];
    if (sortMode === 'title') {
      return copy.sort((a, b) => a.title.localeCompare(b.title));
    }
    if (sortMode === 'duration') {
      return copy.sort((a, b) => b.duration - a.duration);
    }
    return copy;
  }, [tracks, sortMode]);

  const totalSeconds = useMemo(() => {
    return albumData?.duration || tracks.reduce((acc, t) => acc + (t.duration || 0), 0);
  }, [albumData, tracks]);

  const totalDurationFormatted = useMemo(
    () => formatTotalDuration(totalSeconds),
    [totalSeconds]
  );

  // Page artwork comes strictly from this album's own cover (never currentTrack.artwork)
  const rawArtwork =
    albumData?.artwork || selectedAlbum?.artwork || tracks[0]?.artwork || '';
  const heroArtwork = useFallbackArt
    ? rawArtwork
    : upgradeArtworkResolution(rawArtwork) || rawArtwork;

  const albumLabelRef = useRef(albumData?.title || selectedAlbum?.title || 'Unknown Album');
  albumLabelRef.current = albumData?.title || selectedAlbum?.title || 'Unknown Album';

  // Extract 48x48 EDGE / DOMINANT / ACCENT palette exclusively from this album's cover with URL cache, /api/img CORS proxy, and stale-result guard
  useEffect(() => {
    paletteRequestIdRef.current += 1;
    const requestId = paletteRequestIdRef.current;
    const abortController = new AbortController();

    const logExtractedColors = (pal: DynamicPalette) => {
      const edge = pal.edgeRgb || pal.bottomRgb || pal.rgb;
      const dominant = pal.dominantRgb || pal.rgb;
      const accent = pal.accentRgb || pal.secondaryRgb || pal.rgb;
      // Temporary debug log for inspecting extracted Album page colors
      console.log('[AlbumBlendColors]', {
        album: albumLabelRef.current,
        edge: rgbToHex(edge),
        dominant: rgbToHex(dominant),
        accent: rgbToHex(accent),
        isNeutral: Boolean(pal.isNeutral),
        source: pal.source || 'unknown',
      });
    };

    if (!rawArtwork) {
      setBgPalette(NEUTRAL_ARTWORK_PALETTE);
      return () => abortController.abort();
    }

    const cached = getCachedArtworkPalette(rawArtwork, { preserveNeutral: true });
    if (cached) {
      setBgPalette(cached);
      logExtractedColors(cached);
      return () => abortController.abort();
    }

    setBgPalette(NEUTRAL_ARTWORK_PALETTE);
    extractArtworkPalette(rawArtwork, rawArtwork, {
      signal: abortController.signal,
      sampleSize: 48,
      preserveNeutral: true,
      neutralFallback: true,
      useProxyFallback: true,
    }).then((pal) => {
      if (abortController.signal.aborted || paletteRequestIdRef.current !== requestId) {
        return;
      }
      setBgPalette(pal);
      logExtractedColors(pal);
    });

    return () => {
      abortController.abort();
    };
  }, [rawArtwork]);

  const atmosphere = useMemo(
    () =>
      computeAtmosphericPalette(
        bgPalette.dominantRgb || bgPalette.rgb,
        bgPalette.accentRgb || bgPalette.secondaryRgb,
        bgPalette.edgeRgb || bgPalette.bottomRgb,
        { mode: 'page', isNeutral: bgPalette.isNeutral }
      ),
    [bgPalette]
  );

  const isSaved = albumData ? isAlbumSaved(albumData.id) : false;

  const isAlbumCurrentlyPlaying = useMemo(() => {
    if (!currentTrack || tracks.length === 0) return false;
    return isPlaying && tracks.some((t) => t.id === currentTrack.id);
  }, [currentTrack, isPlaying, tracks]);

  const isTrackFromAlbumActive = useMemo(() => {
    if (!currentTrack || tracks.length === 0) return false;
    return tracks.some((t) => t.id === currentTrack.id);
  }, [currentTrack, tracks]);

  const handlePrimaryPlay = () => {
    if (tracks.length === 0) {
      pushToast('No playable tracks available for this album.', 'info');
      return;
    }
    if (isTrackFromAlbumActive) {
      togglePlayPause();
      return;
    }
    playTrack(sortedTracks[0], sortedTracks);
  };

  const handleShuffleAlbum = () => {
    if (tracks.length === 0) return;
    const shuffled = [...tracks].sort(() => Math.random() - 0.5);
    playTrack(shuffled[0], shuffled);
    pushToast(`Shuffling ${albumData?.title || 'Album'}`, 'success');
  };

  const handleQueueAlbum = () => {
    if (tracks.length === 0) return;
    for (const t of sortedTracks) {
      addToQueue(t, false);
    }
    pushToast(`Added ${sortedTracks.length} songs to queue`, 'success');
  };

  const handleOpenArtist = (artistName?: string) => {
    const raw = artistName || albumData?.artist || selectedAlbum?.artist || '';
    const primaryArtist = raw.split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0].trim() || raw;
    if (!primaryArtist) return;
    navigateToArtist({ name: primaryArtist, artwork: rawArtwork });
  };

  const handleShareAlbum = async () => {
    const title = albumData?.title || selectedAlbum?.title || 'Album';
    const artist = albumData?.artist || selectedAlbum?.artist || '';
    const text = artist ? `${title} by ${artist}` : title;
    try {
      if (navigator.share) {
        await navigator.share({ title, text, url: window.location.href });
      } else {
        await navigator.clipboard.writeText(`${text} — ${window.location.href}`);
        pushToast('Album link copied', 'success');
      }
    } catch {
      // User dismissed share sheet
    }
  };

  const cycleSortMode = () => {
    setSortMode((prev) =>
      prev === 'default' ? 'title' : prev === 'title' ? 'duration' : 'default'
    );
  };

  const heroParallaxScale =
    preferences.reduceMotion ? 1 : Math.min(1.09, 1 + Math.max(0, scrollY) * 0.00022);
  const heroFadeOpacity =
    preferences.reduceMotion ? 1 : Math.max(0.45, 1 - Math.max(0, scrollY) / 680);

  const albumTypeLabel = albumData?.type || (tracks.length === 1 ? 'Single' : 'Album');
  const songCountLabel =
    tracks.length > 0 ? `${tracks.length} ${tracks.length === 1 ? 'song' : 'songs'}` : '';
  const metaLine = [
    albumTypeLabel,
    albumData?.releaseYear,
    songCountLabel,
    totalDurationFormatted,
  ]
    .filter(Boolean)
    .join(' · ');

  const bottomPaddingClass = currentTrack
    ? 'wc-dock-clearance pb-[calc(184px+env(safe-area-inset-bottom,0px))] md:pb-32'
    : 'wc-dock-clearance pb-[calc(112px+env(safe-area-inset-bottom,0px))] md:pb-16';

  const localDynamicVars = {
    '--wc-dynamic-r': String(atmosphere.rgb[0]),
    '--wc-dynamic-g': String(atmosphere.rgb[1]),
    '--wc-dynamic-b': String(atmosphere.rgb[2]),
    '--wc-dynamic2-r': String(atmosphere.secondaryRgb[0]),
    '--wc-dynamic2-g': String(atmosphere.secondaryRgb[1]),
    '--wc-dynamic2-b': String(atmosphere.secondaryRgb[2]),
  } as React.CSSProperties;

  // Loading skeleton matching ArtistDetailView
  if (loading && !albumData) {
    return (
      <div
        className={`relative min-h-screen w-full text-white overflow-x-clip ${bottomPaddingClass}`}
        style={{
          ...localDynamicVars,
          backgroundColor: atmosphere.abyss,
        }}
      >
        <AtmosphericBackdrop
          artwork={selectedAlbum?.artwork}
          atmosphere={atmosphere}
          variant="hero-page"
          reduceMotion={preferences.reduceMotion}
        />

        <div className="sticky top-0 z-30 -mb-16 relative flex items-center justify-between px-4 sm:px-6 lg:px-8 pt-[calc(env(safe-area-inset-top,0px)+12px)] pb-3">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[96px] wc-hero-frozen-glass"
            style={{
              background: `linear-gradient(180deg, ${atmosphere.deepRgba(0.34)} 0%, ${atmosphere.midRgba(0.12)} 52%, transparent 100%)`,
            }}
          />
          <button
            type="button"
            onClick={() => setActiveSection('home')}
            aria-label="Back"
            style={atmosphere.glassControlStyle}
            className="relative z-10 overflow-hidden w-11 h-11 rounded-full wc-glass-control wc-liquid-rim flex items-center justify-center text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)] active:scale-95 transition-all"
          >
            <AppIcon name="back" className="w-6 h-6 -ml-0.5" />
          </button>
          <div className="relative z-10 w-24 h-11 rounded-full wc-glass-skeleton" />
        </div>

        <div className="relative z-10 h-[430px] sm:h-[470px] w-full">
          {selectedAlbum?.artwork && (
            <div
              className="w-full h-full overflow-hidden"
              style={{
                maskImage: HERO_DISSOLVE_MASK_GRADIENT,
                WebkitMaskImage: HERO_DISSOLVE_MASK_GRADIENT,
              }}
            >
              <img
                src={upgradeArtworkResolution(selectedAlbum.artwork)}
                alt={selectedAlbum.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-center opacity-68 blur-[2px] scale-105"
              />
            </div>
          )}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 -bottom-20 h-[260px]"
            style={{
              backgroundImage:
                'radial-gradient(ellipse 84% 52% at 50% 54%, rgba(0, 0, 0, 0.3) 0%, rgba(0, 0, 0, 0.14) 36%, rgba(0, 0, 0, 0.04) 60%, rgba(0, 0, 0, 0) 80%)',
            }}
          />
          <div className="absolute inset-x-0 bottom-4 flex flex-col items-center px-6 text-center">
            <h1
              className="font-display text-[30px] sm:text-[40px] font-extrabold tracking-tight text-white"
              style={{ textWrap: 'balance' }}
            >
              {selectedAlbum?.title || 'Loading Album'}
            </h1>
            {selectedAlbum?.artist && (
              <p className="text-[16px] font-medium text-white/75 mt-1.5">
                {selectedAlbum.artist}
              </p>
            )}
          </div>
        </div>

        <div className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 lg:px-10 pt-4 space-y-6">
          <div className="flex items-center justify-center gap-6">
            <div className="w-12 h-12 rounded-full wc-glass-skeleton" />
            <div className="w-[68px] h-[68px] rounded-full wc-glass-skeleton opacity-90" />
            <div className="w-12 h-12 rounded-full wc-glass-skeleton" />
          </div>
          <div className="space-y-3 pt-2">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="flex items-center gap-3.5 py-2">
                <div className="w-7 h-4 rounded wc-glass-skeleton shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-48 rounded wc-glass-skeleton" />
                  <div className="h-3 w-32 rounded wc-glass-skeleton opacity-70" />
                </div>
                <div className="w-10 h-3 rounded wc-glass-skeleton opacity-70 shrink-0" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error || !albumData) {
    return (
      <div
        className={`min-h-screen w-full flex flex-col items-center justify-center px-6 text-center text-white ${bottomPaddingClass}`}
        style={{
          ...localDynamicVars,
          background: `linear-gradient(180deg, ${atmosphere.mid} 0%, ${atmosphere.deep} 100%)`,
        }}
      >
        <p className="text-base font-semibold text-white">Couldn&apos;t open this album</p>
        <p className="text-sm text-white/65 mt-1 max-w-sm">
          {error || 'Album details are currently unavailable.'}
        </p>
        <button
          type="button"
          onClick={() => setActiveSection('home')}
          className="mt-6 h-11 px-6 rounded-full bg-white text-zinc-950 font-semibold text-sm hover:bg-zinc-200 transition-colors"
        >
          Return Home
        </button>
      </div>
    );
  }

  return (
    <div
      className={`relative min-h-screen w-full text-white overflow-x-clip ${
        preferences.reduceMotion ? '' : 'transition-colors duration-500'
      } ${bottomPaddingClass}`}
      style={{
        ...localDynamicVars,
        backgroundColor: atmosphere.abyss,
      }}
    >
      {/* Fixed Full-Viewport Atmospheric Artwork Wash carrying smoothly behind the entire scroll area */}
      <AtmosphericBackdrop
        artwork={!heroImgFailed ? heroArtwork : undefined}
        atmosphere={atmosphere}
        variant="hero-page"
        reduceMotion={preferences.reduceMotion}
      />

      {/* Floating Liquid Glass Top Controls over Progressive Frozen Glass Blur */}
      <header className="sticky top-0 z-30 -mb-[68px] pointer-events-none relative flex items-center justify-between gap-3 px-4 sm:px-6 lg:px-8 pt-[calc(env(safe-area-inset-top,0px)+12px)] pb-3">
        {/* Progressive Frozen Glass Blur with smooth gradient falloff (zero horizontal seam) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-[96px] wc-hero-frozen-glass transition-opacity duration-300"
          style={{
            background: `linear-gradient(180deg, ${atmosphere.deepRgba(0.34)} 0%, ${atmosphere.midRgba(0.12)} 52%, transparent 100%)`,
          }}
        />

        <button
          type="button"
          onClick={() => setActiveSection('home')}
          aria-label="Back"
          style={atmosphere.glassControlStyle}
          className="pointer-events-auto relative z-10 overflow-hidden w-11 h-11 rounded-full wc-glass-control wc-liquid-rim flex items-center justify-center text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)] active:scale-95 transition-all shrink-0"
        >
          <AppIcon name="back" className="w-6 h-6 -ml-0.5" />
        </button>

        {/* Compact Frosted Liquid Glass Right Action Capsule (Share + More) */}
        <div
          style={atmosphere.glassControlStyle}
          className="pointer-events-auto relative z-10 overflow-hidden inline-flex items-center rounded-full wc-glass-control wc-liquid-rim p-0.5 shrink-0"
        >
          <button
            type="button"
            onClick={handleShareAlbum}
            aria-label="Share album"
            className="w-11 h-10 rounded-full flex items-center justify-center text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)] hover:bg-white/14 active:scale-95 transition-all"
          >
            <AppIcon name="share" className="w-[18px] h-[18px]" />
          </button>
          <button
            type="button"
            onClick={() => setAlbumMenuOpen(true)}
            aria-label="More album options"
            className="w-11 h-10 rounded-full flex items-center justify-center text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)] hover:bg-white/14 active:scale-95 transition-all"
          >
            <AppIcon name="more" className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Full-Bleed Edge-to-Edge Immersive Album Artwork Hero */}
      <section className="relative z-10 w-full h-[440px] sm:h-[500px] lg:h-[550px]">
        {heroArtwork && !heroImgFailed ? (
          <div
            className="relative w-full h-full overflow-hidden"
            style={{
              maskImage: HERO_DISSOLVE_MASK_GRADIENT,
              WebkitMaskImage: HERO_DISSOLVE_MASK_GRADIENT,
            }}
          >
            {/* Ambient full-width blurred artwork extension so wide screens preserve square proportions without hard edges */}
            <img
              src={heroArtwork}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className={`hidden sm:block absolute inset-0 w-full h-full object-cover scale-125 blur-[52px] opacity-72 select-none ${
                atmosphere.isNeutral ? 'saturate-[0.7]' : 'saturate-[1.0]'
              }`}
            />
            {/* Edge-to-edge on mobile (natural 1:1 proportions), or full-screen if configured, else seamlessly edge-feathered */}
            <div
              className={`relative w-full h-full overflow-hidden ${
                preferences.fullScreenAlbumCover
                  ? 'max-w-none w-full'
                  : 'sm:max-w-[660px] lg:max-w-[720px] sm:mx-auto sm:wc-artwork-mask-wide'
              }`}
            >
              <img
                src={heroArtwork}
                alt={albumData.title}
                referrerPolicy="no-referrer"
                onError={() => {
                  if (!useFallbackArt && rawArtwork && heroArtwork !== rawArtwork) {
                    setUseFallbackArt(true);
                  } else {
                    setHeroImgFailed(true);
                  }
                }}
                style={{
                  transform: `scale(${heroParallaxScale})`,
                  opacity: heroFadeOpacity,
                }}
                className="w-full h-full object-cover object-center will-change-transform select-none"
              />
            </div>
          </div>
        ) : (
          <div
            className="w-full h-full flex items-center justify-center"
            style={{
              maskImage: HERO_DISSOLVE_MASK_GRADIENT,
              WebkitMaskImage: HERO_DISSOLVE_MASK_GRADIENT,
              background: `radial-gradient(circle at 50% 30%, ${atmosphere.mid} 0%, ${atmosphere.deep} 100%)`,
            }}
          >
            <span className="font-display text-8xl font-extrabold text-white/15 select-none">
              {albumData.title.slice(0, 1).toUpperCase()}
            </span>
          </div>
        )}

        {/* Subtle top protection scrim for floating navigation controls */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/24 via-black/8 to-transparent"
        />

        {/* Unclipped zero-edge radial legibility cloud behind album title & artist (strictly 0 alpha at all edges) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 -bottom-20 h-[280px]"
          style={{
            backgroundImage:
              'radial-gradient(ellipse 84% 52% at 50% 54%, rgba(0, 0, 0, 0.34) 0%, rgba(0, 0, 0, 0.18) 34%, rgba(0, 0, 0, 0.06) 58%, rgba(0, 0, 0, 0) 78%)',
          }}
        />

        {/* Centered Album Identity anchored over the seamless lower hero blend */}
        <div className="absolute inset-x-0 bottom-2.5 z-10 flex flex-col items-center text-center px-5 sm:px-8 min-w-0">
          {metaLine && (
            <p className="text-[12px] font-medium tracking-wide text-white/80 drop-shadow-[0_1px_6px_rgba(0,0,0,0.45)] mb-1.5">
              {metaLine}
            </p>
          )}
          <div className="w-full max-w-3xl min-w-0">
            <AutoMarqueeText
              as="h1"
              text={albumData.title}
              resetKey={albumData.id}
              align="center"
              reduceMotion={preferences.reduceMotion}
              className="font-display text-[30px] sm:text-[40px] lg:text-[48px] font-extrabold tracking-[-0.025em] leading-[1.12] text-white drop-shadow-[0_4px_22px_rgba(0,0,0,0.34)]"
            />
          </div>
          <button
            type="button"
            onClick={() => handleOpenArtist(albumData.artist)}
            className="group inline-flex items-center gap-1 max-w-full text-[16px] sm:text-[18px] font-semibold text-white/88 hover:text-white mt-1.5 transition-colors drop-shadow-[0_1px_8px_rgba(0,0,0,0.35)]"
          >
            <span className="group-hover:underline underline-offset-4 truncate">{albumData.artist}</span>
            <AppIcon name="forward" className="w-4 h-4 text-white/65 group-hover:translate-x-0.5 transition-transform shrink-0" />
          </button>
        </div>
      </section>

      {/* Main Content Container */}
      <div className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 lg:px-10">
        {/* Centered Apple Music 3-Button Action Cluster: Info | Primary Play/Pause | Save Star */}
        <div className="flex items-center justify-center gap-6 pt-3 pb-7">
          <button
            type="button"
            onClick={() => setInfoSheetOpen(true)}
            aria-label="Album info"
            style={atmosphere.glassControlStyle}
            className="w-12 h-12 rounded-full wc-glass-control flex items-center justify-center text-white active:scale-95 transition-all"
          >
            <Info className="w-[21px] h-[21px]" />
          </button>

          <button
            type="button"
            onClick={handlePrimaryPlay}
            aria-label={isAlbumCurrentlyPlaying ? `Pause ${albumData.title}` : `Play ${albumData.title}`}
            className="w-[68px] h-[68px] rounded-full bg-white hover:bg-zinc-100 text-zinc-950 flex items-center justify-center shadow-[0_14px_34px_rgba(0,0,0,0.34)] active:scale-95 transition-all"
          >
            {isAlbumCurrentlyPlaying ? (
              <AppIcon name="pause" className="w-8 h-8" />
            ) : (
              <AppIcon name="play" className="w-8 h-8 translate-x-[2px]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => toggleSaveAlbum(albumData)}
            aria-label={isSaved ? `Remove ${albumData.title} from library` : `Save ${albumData.title} to library`}
            style={isSaved ? undefined : atmosphere.glassControlStyle}
            className={`w-12 h-12 rounded-full flex items-center justify-center active:scale-95 transition-all ${
              isSaved
                ? 'bg-white text-zinc-950 border border-white shadow-[0_10px_24px_rgba(0,0,0,0.24)]'
                : 'wc-glass-control text-white'
            }`}
          >
            <AppIcon name="favorite" active={isSaved} className="w-[20px] h-[20px]" />
          </button>
        </div>

        {/* Album Track List — Clean Transparent Rows without Boxed Cards */}
        <section className="max-w-4xl mx-auto">
          <div className="flex items-center justify-between gap-3 mb-2">
            <h2 className="font-display text-[21px] sm:text-[23px] font-bold tracking-tight text-white">
              Tracks
            </h2>

            {tracks.length > 1 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={handleShuffleAlbum}
                  className="inline-flex items-center gap-1.5 h-10 px-3 rounded-full text-[13px] font-semibold text-white/80 hover:text-white hover:bg-white/[0.10] active:scale-95 transition-all"
                >
                  <AppIcon name="shuffle" className="w-4 h-4" />
                  <span>Shuffle</span>
                </button>
                <button
                  type="button"
                  onClick={cycleSortMode}
                  aria-label={`Sort tracks (${sortMode})`}
                  className="inline-flex items-center gap-1.5 h-10 px-3 rounded-full text-[13px] font-semibold text-white/80 hover:text-white hover:bg-white/[0.10] active:scale-95 transition-all"
                >
                  <AppIcon name="sort-filter" className="w-4 h-4" />
                  <span className="capitalize">
                    {sortMode === 'default' ? 'Order' : sortMode}
                  </span>
                </button>
              </div>
            )}
          </div>

          {sortedTracks.length === 0 ? (
            <p className="text-sm text-white/65 py-10 text-center">
              No tracks available for this release.
            </p>
          ) : (
            <div>
              {sortedTracks.map((track, idx) => {
                const isCurrent = currentTrack?.id === track.id;
                return (
                  <div
                    key={track.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => playTrack(track, sortedTracks)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        playTrack(track, sortedTracks);
                      }
                    }}
                    className={`group flex items-center gap-3 py-2.5 px-2 -mx-2 rounded-xl transition-colors cursor-pointer ${
                      isCurrent
                        ? 'bg-white/[0.11]'
                        : 'hover:bg-white/[0.07] active:bg-white/[0.12]'
                    }`}
                  >
                    {/* Track Number or Active Playback Indicator */}
                    <div className="w-7 flex items-center justify-center shrink-0">
                      {isCurrent ? (
                        isPlaying ? (
                          <span
                            className="flex items-end justify-center gap-[2.5px] h-3.5"
                            aria-label="Now playing"
                          >
                            <span className="w-[2.5px] bg-white rounded-full animate-pulse h-full" />
                            <span className="w-[2.5px] bg-white rounded-full animate-pulse h-2/3" />
                            <span className="w-[2.5px] bg-white rounded-full animate-pulse h-4/5" />
                          </span>
                        ) : (
                          <AppIcon name="play" className="w-3.5 h-3.5 text-white translate-x-[1px]" />
                        )
                      ) : (
                        <span className="text-[14px] font-medium tabular-nums text-white/55 group-hover:text-white/90 transition-colors">
                          {idx + 1}
                        </span>
                      )}
                    </div>

                    {/* Inset Hairline Divider + Title + Artist + Duration + More Button */}
                    <div className="min-w-0 flex-1 flex items-center justify-between gap-2 border-b border-white/[0.11] pb-2.5 -mb-2.5">
                      <div className="min-w-0 flex-1 overflow-hidden">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <AutoMarqueeText
                            as="p"
                            text={track.title}
                            resetKey={track.id}
                            reduceMotion={preferences.reduceMotion}
                            containerClassName="flex-1 min-w-0"
                            className={`text-[15px] font-semibold ${
                              isCurrent ? 'text-white' : 'text-white/95'
                            }`}
                          />
                          {track.isExplicit && (
                            <AppIcon name="explicit" className="w-3.5 h-3.5 text-white/75 shrink-0" />
                          )}
                        </div>
                        <AutoMarqueeText
                          as="p"
                          text={track.artist}
                          resetKey={`${track.id}_art`}
                          reduceMotion={preferences.reduceMotion}
                          containerClassName="mt-0.5"
                          className="text-[13px] text-white/62"
                        />
                      </div>

                      <span className="text-[13px] font-mono tabular-nums text-white/55 shrink-0 pl-2">
                        {formatTime(track.duration)}
                      </span>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          const rect = e.currentTarget.getBoundingClientRect();
                          setActionTrackState({
                            track,
                            anchorY: rect.top + rect.height / 2,
                          });
                        }}
                        aria-label={`More actions for ${track.title}`}
                        className="w-11 h-11 -mr-2 rounded-full flex items-center justify-center text-white/75 hover:text-white hover:bg-white/10 active:scale-95 transition-all shrink-0"
                      >
                        <AppIcon name="more" className="w-[19px] h-[19px]" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Editorial Album Footer Metadata */}
          {(albumData.releaseYear || songCountLabel || totalDurationFormatted) && (
            <div className="pt-7 text-[13px] text-white/55 space-y-1">
              <p>
                {[
                  albumData.releaseYear,
                  [songCountLabel, totalDurationFormatted].filter(Boolean).join(', '),
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          )}
        </section>
      </div>

      {/* Album Info Sheet (triggered by circular 'i' button) */}
      <AnimatePresence>
        {infoSheetOpen && (
          <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setInfoSheetOpen(false)}
              className="absolute inset-0 bg-black/55 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, y: 36 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 36 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              style={{ backgroundImage: atmosphere.sheetGradient }}
              className="dark relative z-10 overflow-hidden w-full sm:max-w-md rounded-t-[28px] sm:rounded-[28px] wc-glass-sheet wc-liquid-rim shadow-[0_24px_60px_-14px_rgba(0,0,0,0.6)] p-6 text-white pb-[calc(24px+env(safe-area-inset-bottom,0px))]"
            >
              <div className="flex items-start justify-between gap-4 mb-5">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-14 h-14 rounded-xl overflow-hidden shrink-0 border border-white/15">
                    <Artwork
                      src={heroArtwork}
                      alt={albumData.title}
                      className="w-full h-full"
                      rounded="rounded-xl"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <AutoMarqueeText
                      as="p"
                      text={albumData.title}
                      resetKey={`${albumData.id}_info`}
                      reduceMotion={preferences.reduceMotion}
                      className="font-display text-lg font-bold text-white"
                    />
                    <button
                      type="button"
                      onClick={() => {
                        setInfoSheetOpen(false);
                        handleOpenArtist(albumData.artist);
                      }}
                      className="text-xs text-white/75 hover:text-white hover:underline truncate mt-0.5 block text-left"
                    >
                      {albumData.artist}
                    </button>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInfoSheetOpen(false)}
                  aria-label="Close album info"
                  className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0"
                >
                  <AppIcon name="close" className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2.5 mb-5">
                <div className="rounded-2xl bg-white/[0.08] p-3 text-center">
                  <p className="font-display text-lg font-bold tabular-nums">{tracks.length}</p>
                  <p className="text-[11px] text-white/60 mt-0.5">Tracks</p>
                </div>
                <div className="rounded-2xl bg-white/[0.08] p-3 text-center">
                  <p className="font-display text-lg font-bold tabular-nums">
                    {totalDurationFormatted || '—'}
                  </p>
                  <p className="text-[11px] text-white/60 mt-0.5">Duration</p>
                </div>
                <div className="rounded-2xl bg-white/[0.08] p-3 text-center">
                  <p className="font-display text-lg font-bold tabular-nums">
                    {albumData.releaseYear || albumTypeLabel}
                  </p>
                  <p className="text-[11px] text-white/60 mt-0.5">
                    {albumData.releaseYear ? albumTypeLabel : 'Format'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    handleShuffleAlbum();
                    setInfoSheetOpen(false);
                  }}
                  className="flex-1 h-12 rounded-full bg-white text-zinc-950 font-semibold text-sm inline-flex items-center justify-center gap-2 hover:bg-zinc-200 transition-colors"
                >
                  <AppIcon name="shuffle" className="w-4 h-4" />
                  <span>Shuffle</span>
                </button>
                <button
                  type="button"
                  onClick={() => toggleSaveAlbum(albumData)}
                  className="flex-1 h-12 rounded-full wc-glass-control font-semibold text-sm inline-flex items-center justify-center gap-2 text-white transition-all active:scale-[0.98]"
                >
                  {isSaved ? <AppIcon name="check" className="w-4 h-4" /> : <AppIcon name="favorite" className="w-4 h-4" />}
                  <span>{isSaved ? 'In Library' : 'Add to Library'}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Album More Options Sheet (triggered by top-right '...') */}
      <AnimatePresence>
        {albumMenuOpen && (
          <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setAlbumMenuOpen(false)}
              className="absolute inset-0 bg-black/55 backdrop-blur-sm"
            />
            <motion.div
              initial={{ opacity: 0, y: 36 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 36 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              style={{ backgroundImage: atmosphere.sheetGradient }}
              className="dark relative z-10 overflow-hidden w-full sm:max-w-md rounded-t-[28px] sm:rounded-[28px] wc-glass-sheet wc-liquid-rim shadow-[0_24px_60px_-14px_rgba(0,0,0,0.6)] p-4 text-white pb-[calc(20px+env(safe-area-inset-bottom,0px))]"
            >
              <div className="flex items-center justify-between gap-3 px-2 pb-3 mb-2 border-b border-white/10">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-11 h-11 rounded-[10px] overflow-hidden shrink-0">
                    <Artwork
                      src={heroArtwork}
                      alt={albumData.title}
                      className="w-full h-full"
                      rounded="rounded-[10px]"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <AutoMarqueeText
                      as="p"
                      text={albumData.title}
                      resetKey={`${albumData.id}_menu`}
                      reduceMotion={preferences.reduceMotion}
                      className="text-sm font-bold text-white"
                    />
                    <AutoMarqueeText
                      as="p"
                      text={albumData.artist}
                      resetKey={`${albumData.id}_menu_art`}
                      reduceMotion={preferences.reduceMotion}
                      className="text-xs text-white/60"
                    />
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setAlbumMenuOpen(false)}
                  aria-label="Close album menu"
                  className="w-10 h-10 rounded-full hover:bg-white/10 flex items-center justify-center text-white/80"
                >
                  <AppIcon name="close" className="w-5 h-5" />
                </button>
              </div>

              <div className="space-y-1">
                <button
                  type="button"
                  onClick={() => {
                    handlePrimaryPlay();
                    setAlbumMenuOpen(false);
                  }}
                  className="w-full h-12 px-3 rounded-xl hover:bg-white/10 flex items-center gap-3.5 text-sm font-medium text-left transition-colors"
                >
                  <AppIcon name="play" className="w-5 h-5 text-white/85" />
                  <span>Play Album</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    handleShuffleAlbum();
                    setAlbumMenuOpen(false);
                  }}
                  className="w-full h-12 px-3 rounded-xl hover:bg-white/10 flex items-center gap-3.5 text-sm font-medium text-left transition-colors"
                >
                  <AppIcon name="shuffle" className="w-5 h-5 text-white/85" />
                  <span>Shuffle Album</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    handleQueueAlbum();
                    setAlbumMenuOpen(false);
                  }}
                  className="w-full h-12 px-3 rounded-xl hover:bg-white/10 flex items-center gap-3.5 text-sm font-medium text-left transition-colors"
                >
                  <AppIcon name="queue" className="w-5 h-5 text-white/85" />
                  <span>Add Album to Queue</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    toggleSaveAlbum(albumData);
                    setAlbumMenuOpen(false);
                  }}
                  className="w-full h-12 px-3 rounded-xl hover:bg-white/10 flex items-center gap-3.5 text-sm font-medium text-left transition-colors"
                >
                  <AppIcon name="favorite" active={isSaved} className="w-5 h-5 text-white" />
                  <span>{isSaved ? 'Remove from Library' : 'Add to Library'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAlbumMenuOpen(false);
                    void downloadAlbumForOffline(albumData.title, albumData.artist, sortedTracks);
                  }}
                  className="w-full h-12 px-3 rounded-xl hover:bg-white/10 flex items-center gap-3.5 text-sm font-medium text-left transition-colors"
                >
                  <AppIcon name="download" className="w-5 h-5 text-white/85" />
                  <span>Download Album</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAlbumMenuOpen(false);
                    handleOpenArtist(albumData.artist);
                  }}
                  className="w-full h-12 px-3 rounded-xl hover:bg-white/10 flex items-center gap-3.5 text-sm font-medium text-left transition-colors"
                >
                  <AppIcon name="account" className="w-5 h-5 text-white/85" />
                  <span>Go to Artist</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAlbumMenuOpen(false);
                    setInfoSheetOpen(true);
                  }}
                  className="w-full h-12 px-3 rounded-xl hover:bg-white/10 flex items-center gap-3.5 text-sm font-medium text-left transition-colors"
                >
                  <Info className="w-5 h-5 text-white/85" />
                  <span>Album Info</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setAlbumMenuOpen(false);
                    handleShareAlbum();
                  }}
                  className="w-full h-12 px-3 rounded-xl hover:bg-white/10 flex items-center gap-3.5 text-sm font-medium text-left transition-colors"
                >
                  <AppIcon name="share" className="w-5 h-5 text-white/85" />
                  <span>Share Album</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Unified Three-Dot Liquid Glass Song Menu */}
      <SongOptionsMenu
        track={actionTrackState?.track || null}
        anchorY={actionTrackState?.anchorY ?? null}
        context="album"
        forceDarkSurface={true}
        contextQueue={sortedTracks}
        onClose={() => setActionTrackState(null)}
        reduceMotion={Boolean(preferences.reduceMotion || preferences.reduceAnimation)}
      />
    </div>
  );
};
