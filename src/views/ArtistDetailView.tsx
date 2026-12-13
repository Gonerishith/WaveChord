import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Info,
  Video,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { AppIcon } from '../components/AppIcon';
import { Artwork } from '../components/Artwork';
import type { AlbumSummary, ArtistSummary, Track } from '../types/music';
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
import { fetchArtistSignature } from '../lib/artistSignatures';
// Use unified getBestArtworkUrl helper for artist track and video artwork
import { getBestArtworkCandidates, getBestArtworkUrl } from '../lib/audioMetadataExport';

type ArtistRelease = AlbumSummary & {
  releaseDate?: string;
  recordType?: string;
};

interface ArtistProfilePayload {
  artist: ArtistSummary;
  tracks: Track[];
  latestRelease: ArtistRelease | null;
  albums: ArtistRelease[];
  singles: ArtistRelease[];
  videos: Track[];
  relatedArtists: ArtistSummary[];
}

function formatReleaseDate(dateStr?: string, fallbackYear?: string): string {
  if (dateStr) {
    const parsed = new Date(`${dateStr}T00:00:00`);
    if (!Number.isNaN(parsed.getTime())) {
      return parsed.toLocaleDateString('en-US', {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
      });
    }
  }
  return fallbackYear || 'Latest Release';
}

function formatCompactCount(count?: number): string | null {
  if (!count || count <= 0) return null;
  if (count >= 1_000_000) return `${(count / 1_000_000).toFixed(1).replace(/\.0$/, '')}M listeners`;
  if (count >= 1_000) return `${Math.round(count / 1_000)}K listeners`;
  return `${count} listeners`;
}

function formatRecordType(recordType?: string, trackCount?: number): string {
  const normalized = (recordType || 'album').toLowerCase();
  const label =
    normalized === 'single' ? 'Single' : normalized === 'ep' ? 'EP' : 'Album';
  if (trackCount && trackCount > 1) {
    return `${label} · ${trackCount} songs`;
  }
  return label;
}



// Helper for high-resolution artist artwork upscaling
function getBestArtistArtworkUrl(url?: string): string {
  if (!url) return '';
  if (url.includes('googleusercontent.com') || url.includes('ggpht.com')) {
    const base = url.split('=')[0];
    return `${base}=w1440-h1440-l95-rj`;
  }
  return url;
}

export const ArtistDetailView: React.FC = () => {
  const {
    selectedArtist,
    setActiveSection,
    playTrack,
    currentTrack,
    isPlaying,
    togglePlayPause,
    navigateToAlbum,
    navigateToArtist,
    isArtistFavorited,
    toggleFavoriteArtist,
    triggerQuickSearch,
    preferences,
    pushToast,
  } = useWaveChord();

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [profile, setProfile] = useState<ArtistProfilePayload | null>(null);
  const [bgPalette, setBgPalette] = useState<DynamicPalette>(NEUTRAL_ARTWORK_PALETTE);
  const [heroImgFailed, setHeroImgFailed] = useState(false);
  const [signatureImgFailed, setSignatureImgFailed] = useState(false);
  const [dynamicSignatureUrl, setDynamicSignatureUrl] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setDynamicSignatureUrl(null);
    setSignatureImgFailed(false);
    const artistName = selectedArtist?.name;
    if (!artistName || preferences.artistSignaturesEnabled === false) return;

    fetchArtistSignature(artistName, preferences.artistSignatureApiUrl).then((url) => {
      if (active && url) {
        setDynamicSignatureUrl(url);
      }
    });
    return () => {
      active = false;
    };
  }, [selectedArtist?.name, preferences.artistSignaturesEnabled, preferences.artistSignatureApiUrl]);

  const [showAllSongs, setShowAllSongs] = useState(false);
  const [scrollY, setScrollY] = useState(0);
  const [infoSheetOpen, setInfoSheetOpen] = useState(false);
  const [artistMenuOpen, setArtistMenuOpen] = useState(false);
  const [actionTrackState, setActionTrackState] = useState<{
    track: Track;
    anchorY: number | null;
  } | null>(null);

  const rafRef = useRef<number | null>(null);
  const paletteRequestIdRef = useRef(0);

  // Reset scroll & stale profile state on artist change so previous artist artwork/colors never bleed
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
    setProfile(null);
    setShowAllSongs(false);
    setInfoSheetOpen(false);
    setArtistMenuOpen(false);
    setActionTrackState(null);
    setHeroImgFailed(false);
    setSignatureImgFailed(false);
  }, [selectedArtist?.name]);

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

  // Fetch live artist profile data (with stale-request cancellation)
  useEffect(() => {
    let active = true;
    if (!selectedArtist?.name) {
      setActiveSection('home');
      return;
    }

    (async () => {
      setLoading(true);
      setError(null);
      try {
        const params = new URLSearchParams({ name: selectedArtist.name });
        const res = await fetch(`/api/artist?${params.toString()}`);
        if (!res.ok) throw new Error('Unable to load artist profile right now.');
        const data = (await res.json()) as Partial<ArtistProfilePayload>;
        if (!active) return;

        const resolvedArtist: ArtistSummary = data.artist || {
          id: `art_${selectedArtist.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
          provider: 'saavn',
          name: selectedArtist.name,
          artwork: selectedArtist.artwork || '',
        };

        const normalized: ArtistProfilePayload = {
          artist: resolvedArtist,
          tracks: Array.isArray(data.tracks) ? data.tracks : [],
          latestRelease: data.latestRelease || null,
          albums: Array.isArray(data.albums) ? data.albums : [],
          singles: Array.isArray(data.singles) ? data.singles : [],
          videos: Array.isArray(data.videos) ? data.videos : [],
          relatedArtists: Array.isArray(data.relatedArtists) ? data.relatedArtists : [],
        };

        setProfile(normalized);
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : 'Failed to load artist.');
        }
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
  }, [selectedArtist, setActiveSection]);

  const artistData = profile?.artist || null;
  const tracks = profile?.tracks || [];
  const albums = profile?.albums || [];
  const singles = profile?.singles || [];
  const videos = profile?.videos || [];
  const relatedArtists = profile?.relatedArtists || [];

  // Page artwork comes strictly from this artist's own photo (never currentTrack.artwork)
  const heroArtwork =
    artistData?.artwork || selectedArtist?.artwork || tracks[0]?.artwork || '';

  const artistLabelRef = useRef(artistData?.name || selectedArtist?.name || 'Unknown Artist');
  artistLabelRef.current = artistData?.name || selectedArtist?.name || 'Unknown Artist';

  // Extract 48x48 EDGE / DOMINANT / ACCENT palette exclusively from this artist's photo with URL cache, /api/img CORS proxy, and stale-result guard
  useEffect(() => {
    paletteRequestIdRef.current += 1;
    const requestId = paletteRequestIdRef.current;
    const abortController = new AbortController();

    const logExtractedColors = (pal: DynamicPalette) => {
      const edge = pal.edgeRgb || pal.bottomRgb || pal.rgb;
      const dominant = pal.dominantRgb || pal.rgb;
      const accent = pal.accentRgb || pal.secondaryRgb || pal.rgb;
      // Temporary debug log for inspecting extracted Artist page colors
      console.log('[ArtistBlendColors]', {
        artist: artistLabelRef.current,
        edge: rgbToHex(edge),
        dominant: rgbToHex(dominant),
        accent: rgbToHex(accent),
        isNeutral: Boolean(pal.isNeutral),
        source: pal.source || 'unknown',
      });
    };

    if (!heroArtwork) {
      setBgPalette(NEUTRAL_ARTWORK_PALETTE);
      return () => abortController.abort();
    }

    const cached = getCachedArtworkPalette(heroArtwork, { preserveNeutral: true });
    if (cached) {
      setBgPalette(cached);
      logExtractedColors(cached);
      return () => abortController.abort();
    }

    setBgPalette(NEUTRAL_ARTWORK_PALETTE);
    extractArtworkPalette(heroArtwork, heroArtwork, {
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
  }, [heroArtwork]);

  const featuredRelease: ArtistRelease | null = useMemo(() => {
    if (profile?.latestRelease) return profile.latestRelease;
    if (albums.length > 0) return albums[0];
    if (singles.length > 0) return singles[0];
    if (tracks.length > 0) {
      const top = tracks[0];
      return {
        id: `rel_${top.id}`,
        provider: top.provider,
        title: top.album || top.title,
        artist: artistData?.name || top.artist,
        artwork: top.artwork,
        releaseYear: top.releaseYear,
        recordType: 'single',
      };
    }
    return null;
  }, [profile?.latestRelease, albums, singles, tracks, artistData?.name]);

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

  const followed = artistData ? isArtistFavorited(artistData.id) : false;

  const isArtistCurrentlyPlaying = useMemo(() => {
    if (!currentTrack || !artistData) return false;
    const artistLower = artistData.name.toLowerCase();
    return (
      isPlaying &&
      (currentTrack.artist.toLowerCase().includes(artistLower) ||
        tracks.some((t) => t.id === currentTrack.id))
    );
  }, [currentTrack, artistData, isPlaying, tracks]);

  const handlePrimaryPlay = () => {
    if (tracks.length === 0) {
      pushToast('No playable songs found for this artist yet.', 'info');
      return;
    }
    if (
      currentTrack &&
      artistData &&
      (currentTrack.artist.toLowerCase().includes(artistData.name.toLowerCase()) ||
        tracks.some((t) => t.id === currentTrack.id))
    ) {
      togglePlayPause();
      return;
    }
    playTrack(tracks[0], tracks);
  };

  const handleShuffleArtist = () => {
    if (tracks.length === 0) return;
    const shuffled = [...tracks].sort(() => Math.random() - 0.5);
    playTrack(shuffled[0], shuffled);
    pushToast(`Shuffling ${artistData?.name || 'Artist'}`, 'success');
  };

  const handleShareArtist = async () => {
    const name = artistData?.name || selectedArtist?.name || 'Artist';
    const text = `Listen to ${name} on WaveChord`;
    try {
      if (navigator.share) {
        await navigator.share({ title: name, text, url: window.location.href });
      } else {
        await navigator.clipboard.writeText(`${name} — ${window.location.href}`);
        pushToast(`Copied ${name} link`, 'success');
      }
    } catch {
      // User dismissed native share sheet
    }
  };

  const heroParallaxScale =
    preferences.reduceMotion ? 1 : Math.min(1.09, 1 + Math.max(0, scrollY) * 0.00022);
  const heroFadeOpacity =
    preferences.reduceMotion ? 1 : Math.max(0.45, 1 - Math.max(0, scrollY) / 680);
  const signatureScrollOpacity =
    preferences.reduceMotion ? 1 : Math.max(0, 1 - Math.max(0, scrollY) / 180);
  const signatureScrollLift =
    preferences.reduceMotion ? 0 : -Math.min(18, Math.max(0, scrollY) * 0.12);
  const effectiveSignatureUrl = dynamicSignatureUrl || artistData?.signatureUrl;
  const hasAuthorizedSignature = Boolean(
    preferences.artistSignaturesEnabled !== false &&
    effectiveSignatureUrl &&
    !signatureImgFailed
  );

  const visibleTracks = showAllSongs ? tracks : tracks.slice(0, 5);
  const followerLabel = formatCompactCount(artistData?.followerCount);
  const metaLine = [artistData?.genre, followerLabel].filter(Boolean).join(' · ');

  const bottomPaddingClass = currentTrack
    ? 'wc-dock-clearance pb-[calc(184px+env(safe-area-inset-bottom,0px))] md:pb-32'
    : 'wc-dock-clearance pb-[calc(112px+env(safe-area-inset-bottom,0px))] md:pb-16';

  const localDynamicVars = {
    '--theme-1': `${atmosphere.rgb[0]}, ${atmosphere.rgb[1]}, ${atmosphere.rgb[2]}`,
    '--theme-2': `${atmosphere.secondaryRgb[0]}, ${atmosphere.secondaryRgb[1]}, ${atmosphere.secondaryRgb[2]}`,
    '--wc-dynamic-r': String(atmosphere.rgb[0]),
    '--wc-dynamic-g': String(atmosphere.rgb[1]),
    '--wc-dynamic-b': String(atmosphere.rgb[2]),
    '--wc-dynamic2-r': String(atmosphere.secondaryRgb[0]),
    '--wc-dynamic2-g': String(atmosphere.secondaryRgb[1]),
    '--wc-dynamic2-b': String(atmosphere.secondaryRgb[2]),
  } as React.CSSProperties;

  // Loading skeleton with smooth artwork tone
  if (loading && !profile) {
    return (
      <div
        className={`relative min-h-screen w-full text-white overflow-x-clip ${bottomPaddingClass}`}
        style={{
          ...localDynamicVars,
          backgroundColor: atmosphere.abyss,
        }}
      >
        <AtmosphericBackdrop
          artwork={selectedArtist?.artwork}
          atmosphere={atmosphere}
          variant="hero-page"
          reduceMotion={preferences.reduceMotion}
        />

        {/* Top bar skeleton */}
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

        {/* Full-bleed hero placeholder */}
        <div className="relative z-10 h-[430px] sm:h-[470px] w-full">
          {selectedArtist?.artwork && (
            <div
              className="w-full h-full overflow-hidden"
              style={{
                maskImage: HERO_DISSOLVE_MASK_GRADIENT,
                WebkitMaskImage: HERO_DISSOLVE_MASK_GRADIENT,
              }}
            >
              <img
                src={selectedArtist.artwork}
                alt={selectedArtist.name}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover object-[center_20%] opacity-68 blur-[2px] scale-105"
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
              className="font-display text-[34px] sm:text-[42px] font-extrabold tracking-tight text-white"
              style={{ textWrap: 'balance' }}
            >
              {selectedArtist?.name || 'Loading Artist'}
            </h1>
          </div>
        </div>

        {/* Action buttons & card skeleton */}
        <div className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 lg:px-10 pt-4 space-y-6">
          <div className="flex items-center justify-center gap-6">
            <div className="w-12 h-12 rounded-full wc-glass-skeleton" />
            <div className="w-[68px] h-[68px] rounded-full wc-glass-skeleton opacity-90" />
            <div className="w-12 h-12 rounded-full wc-glass-skeleton" />
          </div>
          <div className="h-[110px] rounded-[22px] wc-glass-skeleton max-w-2xl mx-auto" />
          <div className="space-y-3 pt-2">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex items-center gap-3.5 py-1.5">
                <div className="w-12 h-12 rounded-[10px] wc-glass-skeleton shrink-0" />
                <div className="flex-1 space-y-2">
                  <div className="h-3.5 w-44 rounded wc-glass-skeleton" />
                  <div className="h-3 w-32 rounded wc-glass-skeleton opacity-70" />
                </div>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  if (error || !artistData) {
    return (
      <div
        className={`min-h-screen w-full flex flex-col items-center justify-center px-6 text-center text-white ${bottomPaddingClass}`}
        style={{
          ...localDynamicVars,
          background: `linear-gradient(180deg, ${atmosphere.mid} 0%, ${atmosphere.deep} 100%)`,
        }}
      >
        <p className="text-base font-semibold text-white">Couldn&apos;t open this artist</p>
        <p className="text-sm text-white/65 mt-1 max-w-sm">
          {error || 'Artist profile information is currently unavailable.'}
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
            onClick={handleShareArtist}
            aria-label="Share artist"
            className="w-11 h-10 rounded-full flex items-center justify-center text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)] hover:bg-white/14 active:scale-95 transition-all"
          >
            <AppIcon name="share" className="w-[18px] h-[18px]" />
          </button>
          <button
            type="button"
            onClick={() => setArtistMenuOpen(true)}
            aria-label="More artist options"
            className="w-11 h-10 rounded-full flex items-center justify-center text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.45)] hover:bg-white/14 active:scale-95 transition-all"
          >
            <AppIcon name="more" className="w-5 h-5" />
          </button>
        </div>
      </header>

      {/* Full-Bleed Edge-to-Edge Immersive Artist Hero */}
      <section className="relative z-10 w-full h-[440px] sm:h-[500px] lg:h-[550px]">
        {heroArtwork && !heroImgFailed ? (
          <div
            className="w-full h-full overflow-hidden"
            style={{
              maskImage: HERO_DISSOLVE_MASK_GRADIENT,
              WebkitMaskImage: HERO_DISSOLVE_MASK_GRADIENT,
            }}
          >
            <img
              src={getBestArtistArtworkUrl(heroArtwork)}
              alt={artistData.name}
              referrerPolicy="no-referrer"
              onError={() => setHeroImgFailed(true)}
              style={{
                transform: `scale(${heroParallaxScale})`,
                opacity: heroFadeOpacity,
              }}
              className="w-full h-full object-cover object-[center_20%] will-change-transform select-none"
            />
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
              {artistData.name.slice(0, 1).toUpperCase()}
            </span>
          </div>
        )}

        {/* Subtle top protection scrim for floating navigation controls */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/24 via-black/8 to-transparent"
        />

        {/* Unclipped zero-edge radial legibility cloud behind signature & artist name (strictly 0 alpha at all edges) */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-x-0 -bottom-20 h-[280px]"
          style={{
            backgroundImage:
              'radial-gradient(ellipse 84% 52% at 50% 54%, rgba(0, 0, 0, 0.34) 0%, rgba(0, 0, 0, 0.18) 34%, rgba(0, 0, 0, 0.06) 58%, rgba(0, 0, 0, 0) 78%)',
          }}
        />

        {/* Centered Artist Identity anchored over the seamless lower hero blend */}
        <div className="absolute inset-x-0 bottom-3 z-10 flex flex-col items-center text-center px-5 sm:px-8">
          {/* Apple Music-inspired Artist Signature Treatment (authentic asset when available, else refined handwritten typography) */}
          <div
            aria-hidden="true"
            style={{
              opacity: signatureScrollOpacity,
              transform: `translate3d(0, ${signatureScrollLift}px, 0)`,
            }}
            className="pointer-events-none select-none will-change-transform mb-0.5 max-w-full px-3"
          >
            <motion.div
              key={artistData.id}
              initial={preferences.reduceMotion ? false : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.72, delay: 0.1, ease: [0.16, 1, 0.3, 1] }}
              className="flex items-center justify-center"
            >
              {hasAuthorizedSignature && effectiveSignatureUrl ? (
                <img
                  src={effectiveSignatureUrl}
                  alt=""
                  referrerPolicy="no-referrer"
                  onError={() => setSignatureImgFailed(true)}
                  style={{
                    filter: `brightness(0) invert(1) drop-shadow(${atmosphere.signatureDropShadow})`,
                  }}
                  className="max-h-14 sm:max-h-16 max-w-[240px] sm:max-w-[300px] w-auto object-contain opacity-90"
                />
              ) : (
                <span
                  style={{
                    color: atmosphere.signatureColor,
                    textShadow: atmosphere.signatureShadow,
                  }}
                  className="font-signature block text-[36px] sm:text-[46px] lg:text-[54px] leading-[1.02] tracking-[0.01em] -rotate-[2deg] max-w-[90vw] sm:max-w-xl truncate px-2 py-0.5"
                >
                  {artistData.name}
                </span>
              )}
            </motion.div>
          </div>

          {metaLine && (
            <p className="text-[12px] font-medium tracking-wide text-white/80 drop-shadow-[0_1px_6px_rgba(0,0,0,0.45)] mb-1.5">
              {metaLine}
            </p>
          )}
          <h1
            className="font-display text-[34px] sm:text-[44px] lg:text-[52px] font-extrabold tracking-[-0.025em] leading-[1.06] text-white max-w-3xl drop-shadow-[0_4px_22px_rgba(0,0,0,0.34)]"
            style={{ textWrap: 'balance' }}
          >
            {artistData.name}
          </h1>
        </div>
      </section>

      {/* Main Content Container */}
      <div className="relative z-10 max-w-5xl mx-auto px-4 sm:px-6 lg:px-10">
        {/* Centered Apple Music 3-Button Action Cluster: Info | Primary Play | Favorite Star */}
        <div className="flex items-center justify-center gap-6 pt-3 pb-6">
          <button
            type="button"
            onClick={() => setInfoSheetOpen(true)}
            aria-label="Artist info"
            style={atmosphere.glassControlStyle}
            className="w-12 h-12 rounded-full wc-glass-control flex items-center justify-center text-white active:scale-95 transition-all"
          >
            <Info className="w-[21px] h-[21px]" />
          </button>

          <button
            type="button"
            onClick={handlePrimaryPlay}
            aria-label={isArtistCurrentlyPlaying ? `Pause ${artistData.name}` : `Play ${artistData.name}`}
            className="w-[68px] h-[68px] rounded-full bg-white hover:bg-zinc-100 text-zinc-950 flex items-center justify-center shadow-[0_14px_34px_rgba(0,0,0,0.34)] active:scale-95 transition-all"
          >
            {isArtistCurrentlyPlaying ? (
              <AppIcon name="pause" className="w-8 h-8" />
            ) : (
              <AppIcon name="play" className="w-8 h-8 translate-x-[2px]" />
            )}
          </button>

          <button
            type="button"
            onClick={() => toggleFavoriteArtist(artistData)}
            aria-label={followed ? `Unfavorite ${artistData.name}` : `Favorite ${artistData.name}`}
            style={followed ? undefined : atmosphere.glassControlStyle}
            className={`w-12 h-12 rounded-full flex items-center justify-center active:scale-95 transition-all ${
              followed
                ? 'bg-white text-zinc-950 border border-white shadow-[0_10px_24px_rgba(0,0,0,0.24)]'
                : 'wc-glass-control text-white'
            }`}
          >
            <AppIcon name="favorite" active={followed} className="w-[20px] h-[20px]" />
          </button>
        </div>

        {/* Editorial Featured Release Card (Apple Music translucent glass surface) */}
        {featuredRelease && (
          <div className="max-w-2xl mx-auto mb-8">
            <div
              role="button"
              tabIndex={0}
              onClick={() =>
                navigateToAlbum({
                  title: featuredRelease.title,
                  artist: featuredRelease.artist || artistData.name,
                  artwork: featuredRelease.artwork,
                })
              }
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  navigateToAlbum({
                    title: featuredRelease.title,
                    artist: featuredRelease.artist || artistData.name,
                    artwork: featuredRelease.artwork,
                  });
                }
              }}
              style={atmosphere.glassSurfaceStyle}
              className="group relative overflow-hidden flex items-center gap-3.5 sm:gap-4 rounded-[22px] wc-glass-surface wc-liquid-rim p-3.5 sm:p-4 cursor-pointer transition-all active:scale-[0.99]"
            >
              <div className="w-[82px] h-[82px] sm:w-[92px] sm:h-[92px] rounded-[14px] overflow-hidden shrink-0 shadow-[0_8px_20px_rgba(0,0,0,0.28)]">
                <Artwork
                  src={featuredRelease.artwork || heroArtwork}
                  alt={featuredRelease.title}
                  className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                  rounded="rounded-[14px]"
                  iconSize={28}
                />
              </div>

              <div className="min-w-0 flex-1 overflow-hidden">
                <p className="text-[12px] font-medium text-white/70">
                  {formatReleaseDate(featuredRelease.releaseDate, featuredRelease.releaseYear)}
                </p>
                <AutoMarqueeText
                  as="p"
                  text={featuredRelease.title}
                  resetKey={featuredRelease.id}
                  reduceMotion={preferences.reduceMotion}
                  containerClassName="mt-0.5"
                  className="text-[16px] sm:text-[17px] font-bold text-white leading-snug"
                />
                <p className="text-[13px] font-medium text-white/68 mt-0.5 truncate">
                  {formatRecordType(featuredRelease.recordType, featuredRelease.trackCount)}
                </p>
              </div>

              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  navigateToAlbum({
                    title: featuredRelease.title,
                    artist: featuredRelease.artist || artistData.name,
                    artwork: featuredRelease.artwork,
                  });
                }}
                aria-label={`Open ${featuredRelease.title}`}
                className="w-11 h-11 rounded-full bg-white/[0.10] group-hover:bg-white/[0.20] flex items-center justify-center text-white/90 shrink-0 transition-colors"
              >
                <AppIcon name="forward" className="w-5 h-5" />
              </button>
            </div>
          </div>
        )}

        {/* Top Songs Section — Minimal Apple Music Rows (No Dark Box Container) */}
        <section className="mb-10">
          <div className="flex items-center justify-between gap-4 mb-2.5">
            <button
              type="button"
              onClick={() => tracks.length > 5 && setShowAllSongs((prev) => !prev)}
              className="group inline-flex items-center gap-1 text-left focus-visible:outline-none"
            >
              <h2 className="font-display text-[21px] sm:text-[23px] font-bold tracking-tight text-white">
                Top Songs
              </h2>
              {tracks.length > 5 && (
                <AppIcon
                  name="forward"
                  className={`w-5 h-5 text-white/65 transition-transform duration-200 ${
                    showAllSongs ? 'rotate-90' : 'group-hover:translate-x-0.5'
                  }`}
                />
              )}
            </button>

            {tracks.length > 5 && (
              <button
                type="button"
                onClick={() => setShowAllSongs((prev) => !prev)}
                className="text-[13px] font-semibold text-white/75 hover:text-white transition-colors px-2 py-1"
              >
                {showAllSongs ? 'Show less' : `See all (${tracks.length})`}
              </button>
            )}
          </div>

          {tracks.length === 0 ? (
            <p className="text-sm text-white/65 py-6">
              No top songs available right now for this artist.
            </p>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 lg:gap-x-8">
              {visibleTracks.map((track) => {
                const isCurrent = currentTrack?.id === track.id;
                const supportingText = [
                  track.album && track.album.toLowerCase() !== track.title.toLowerCase()
                    ? track.album
                    : track.artist,
                  track.releaseYear,
                ]
                  .filter(Boolean)
                  .join(' · ');

                return (
                  <div
                    key={track.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => playTrack(track, tracks)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        playTrack(track, tracks);
                      }
                    }}
                    className={`group flex items-center gap-3.5 py-2.5 px-2 -mx-2 rounded-xl transition-colors cursor-pointer ${
                      isCurrent ? 'bg-white/[0.11]' : 'hover:bg-white/[0.07] active:bg-white/[0.12]'
                    }`}
                  >
                    {/* 48x48 Rounded Square Thumbnail */}
                    <div className="relative w-12 h-12 rounded-[10px] overflow-hidden shrink-0 shadow-[0_4px_12px_rgba(0,0,0,0.22)]">
                      <Artwork
                        src={getBestArtworkUrl(track) || heroArtwork}
                        fallbackUrls={getBestArtworkCandidates(track)}
                        alt={track.title}
                        className="w-full h-full object-cover"
                        rounded="rounded-[10px]"
                        iconSize={18}
                      />
                      {isCurrent && (
                        <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
                          {isPlaying ? (
                            <span className="flex items-end gap-[2.5px] h-3.5" aria-hidden="true">
                              <span className="w-[2.5px] bg-white rounded-full animate-pulse h-full" />
                              <span className="w-[2.5px] bg-white rounded-full animate-pulse h-2/3" />
                              <span className="w-[2.5px] bg-white rounded-full animate-pulse h-4/5" />
                            </span>
                          ) : (
                            <AppIcon name="play" className="w-4 h-4 text-white translate-x-[1px]" />
                          )}
                        </div>
                      )}
                    </div>

                    {/* Inset Divider + Song Metadata + More Menu */}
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
                          text={supportingText}
                          resetKey={`${track.id}_sub`}
                          reduceMotion={preferences.reduceMotion}
                          containerClassName="mt-0.5"
                          className="text-[13px] text-white/62"
                        />
                      </div>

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
        </section>

        {/* Albums Carousel */}
        {albums.length > 0 && (
          <section className="mb-10">
            <div className="flex items-center justify-between mb-3.5">
              <h2 className="font-display text-[21px] sm:text-[23px] font-bold tracking-tight text-white">
                Albums
              </h2>
            </div>
            <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2 -mx-5 px-5 sm:mx-0 sm:px-0 scroll-px-5 sm:scroll-px-0 snap-x snap-mandatory">
              {albums.map((album) => (
                <button
                  key={album.id}
                  type="button"
                  onClick={() =>
                    navigateToAlbum({
                      title: album.title,
                      artist: album.artist || artistData.name,
                      artwork: album.artwork,
                    })
                  }
                  className="group w-[156px] sm:w-[176px] shrink-0 snap-start text-left focus-visible:outline-none"
                >
                  <div className="aspect-square w-full rounded-[16px] overflow-hidden shadow-[0_10px_28px_rgba(0,0,0,0.28)] bg-white/10 mb-2.5">
                    <Artwork
                      src={album.artwork}
                      alt={album.title}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      rounded="rounded-[16px]"
                    />
                  </div>
                  <AutoMarqueeText
                    as="p"
                    text={album.title}
                    resetKey={album.id}
                    reduceMotion={preferences.reduceMotion}
                    className="text-[14px] font-semibold text-white leading-snug"
                  />
                  <p className="text-[12px] text-white/62 truncate mt-0.5">
                    {album.releaseYear || 'Album'}
                  </p>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Singles & EPs Carousel */}
        {singles.length > 0 && (
          <section className="mb-10">
            <div className="flex items-center justify-between mb-3.5">
              <h2 className="font-display text-[21px] sm:text-[23px] font-bold tracking-tight text-white">
                Singles &amp; EPs
              </h2>
            </div>
            <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2 -mx-5 px-5 sm:mx-0 sm:px-0 scroll-px-5 sm:scroll-px-0 snap-x snap-mandatory">
              {singles.map((release) => (
                <button
                  key={release.id}
                  type="button"
                  onClick={() =>
                    navigateToAlbum({
                      title: release.title,
                      artist: release.artist || artistData.name,
                      artwork: release.artwork,
                    })
                  }
                  className="group w-[156px] sm:w-[176px] shrink-0 snap-start text-left focus-visible:outline-none"
                >
                  <div className="aspect-square w-full rounded-[16px] overflow-hidden shadow-[0_10px_28px_rgba(0,0,0,0.28)] bg-white/10 mb-2.5">
                    <Artwork
                      src={release.artwork}
                      alt={release.title}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      rounded="rounded-[16px]"
                    />
                  </div>
                  <AutoMarqueeText
                    as="p"
                    text={release.title}
                    resetKey={release.id}
                    reduceMotion={preferences.reduceMotion}
                    className="text-[14px] font-semibold text-white leading-snug"
                  />
                  <p className="text-[12px] text-white/62 truncate mt-0.5">
                    {release.releaseYear ? `${release.releaseYear} · ` : ''}
                    {release.recordType === 'ep' ? 'EP' : 'Single'}
                  </p>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Music Videos Carousel */}
        {videos.length > 0 && (
          <section className="mb-10">
            <div className="flex items-center gap-2 mb-3.5">
              <h2 className="font-display text-[21px] sm:text-[23px] font-bold tracking-tight text-white">
                Music Videos
              </h2>
            </div>
            <div className="flex gap-4 overflow-x-auto no-scrollbar pb-2 -mx-5 px-5 sm:mx-0 sm:px-0 scroll-px-5 sm:scroll-px-0 snap-x snap-mandatory">
              {videos.map((vid) => (
                <button
                  key={vid.id}
                  type="button"
                  onClick={() => playTrack(vid, videos)}
                  className="group w-[256px] sm:w-[290px] shrink-0 snap-start text-left focus-visible:outline-none"
                >
                  <div className="relative aspect-video w-full rounded-[16px] overflow-hidden shadow-[0_10px_28px_rgba(0,0,0,0.28)] bg-black/30 mb-2.5">
                    <Artwork
                      src={getBestArtworkUrl(vid)}
                      fallbackUrls={getBestArtworkCandidates(vid)}
                      alt={vid.title}
                      className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-300"
                      rounded="rounded-[16px]"
                    />
                    <div className="absolute inset-0 bg-black/20 group-hover:bg-black/10 transition-colors flex items-center justify-center">
                      <span className="w-11 h-11 rounded-full wc-glass-control flex items-center justify-center text-white">
                        <AppIcon name="play" className="w-5 h-5 translate-x-[1px]" />
                      </span>
                    </div>
                  </div>
                  <AutoMarqueeText
                    as="p"
                    text={vid.title}
                    resetKey={vid.id}
                    reduceMotion={preferences.reduceMotion}
                    className="text-[14px] font-semibold text-white"
                  />
                  <div className="text-[12px] text-white/62 mt-0.5 flex items-center gap-1 min-w-0">
                    <Video className="w-3 h-3 shrink-0" />
                    <AutoMarqueeText
                      as="span"
                      text={vid.artist}
                      resetKey={`${vid.id}_art`}
                      reduceMotion={preferences.reduceMotion}
                      containerClassName="flex-1 min-w-0"
                      className="text-[12px] text-white/62"
                    />
                  </div>
                </button>
              ))}
            </div>
          </section>
        )}

        {/* Similar Artists Carousel */}
        {relatedArtists.length > 0 && (
          <section className="mb-4">
            <h2 className="font-display text-[21px] sm:text-[23px] font-bold tracking-tight text-white mb-4">
              Similar Artists
            </h2>
            <div className="flex gap-5 overflow-x-auto no-scrollbar pb-2 -mx-5 px-5 sm:mx-0 sm:px-0 scroll-px-5 sm:scroll-px-0 snap-x snap-mandatory">
              {relatedArtists.map((rel) => (
                <button
                  key={rel.id}
                  type="button"
                  onClick={() => navigateToArtist({ name: rel.name, artwork: rel.artwork })}
                  className="group w-[112px] sm:w-[126px] shrink-0 snap-start flex flex-col items-center text-center focus-visible:outline-none"
                >
                  <div className="w-[108px] h-[108px] sm:w-[122px] sm:h-[122px] rounded-full overflow-hidden shadow-[0_10px_26px_rgba(0,0,0,0.3)] bg-white/10 mb-2.5">
                    <Artwork
                      src={rel.artwork}
                      alt={rel.name}
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      rounded="rounded-full"
                    />
                  </div>
                  <AutoMarqueeText
                    as="p"
                    text={rel.name}
                    resetKey={rel.id}
                    align="center"
                    reduceMotion={preferences.reduceMotion}
                    className="text-[13px] font-semibold text-white/95 leading-tight"
                  />
                </button>
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Artist Info Sheet (triggered by circular 'i' button) */}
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
                  <div className="w-14 h-14 rounded-full overflow-hidden shrink-0 border border-white/15">
                    <Artwork src={heroArtwork} alt={artistData.name} className="w-full h-full" rounded="rounded-full" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-display text-lg font-bold truncate">{artistData.name}</p>
                    <p className="text-xs text-white/65 truncate mt-0.5">
                      {artistData.genre || 'Artist Profile'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setInfoSheetOpen(false)}
                  aria-label="Close artist info"
                  className="w-10 h-10 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white shrink-0"
                >
                  <AppIcon name="close" className="w-5 h-5" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2.5 mb-5">
                <div className="rounded-2xl bg-white/[0.08] p-3 text-center">
                  <p className="font-display text-lg font-bold tabular-nums">{tracks.length}</p>
                  <p className="text-[11px] text-white/60 mt-0.5">Top Songs</p>
                </div>
                <div className="rounded-2xl bg-white/[0.08] p-3 text-center">
                  <p className="font-display text-lg font-bold tabular-nums">
                    {albums.length + singles.length}
                  </p>
                  <p className="text-[11px] text-white/60 mt-0.5">Releases</p>
                </div>
                <div className="rounded-2xl bg-white/[0.08] p-3 text-center">
                  <p className="font-display text-lg font-bold tabular-nums">
                    {artistData.followerCount
                      ? artistData.followerCount >= 1_000_000
                        ? `${(artistData.followerCount / 1_000_000).toFixed(1)}M`
                        : artistData.followerCount >= 1_000
                        ? `${Math.round(artistData.followerCount / 1_000)}K`
                        : String(artistData.followerCount)
                      : '—'}
                  </p>
                  <p className="text-[11px] text-white/60 mt-0.5">Listeners</p>
                </div>
              </div>

              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => {
                    handleShuffleArtist();
                    setInfoSheetOpen(false);
                  }}
                  className="flex-1 h-12 rounded-full bg-white text-zinc-950 font-semibold text-sm inline-flex items-center justify-center gap-2 hover:bg-zinc-200 transition-colors"
                >
                  <AppIcon name="shuffle" className="w-4 h-4" />
                  <span>Shuffle</span>
                </button>
                <button
                  type="button"
                  onClick={() => toggleFavoriteArtist(artistData)}
                  className="flex-1 h-12 rounded-full wc-glass-control font-semibold text-sm inline-flex items-center justify-center gap-2 text-white transition-all active:scale-[0.98]"
                >
                  {followed ? <AppIcon name="check" className="w-4 h-4" /> : <AppIcon name="favorite" className="w-4 h-4" />}
                  <span>{followed ? 'Favorited' : 'Favorite'}</span>
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Artist More Options Sheet (triggered by top-right '...') */}
      <AnimatePresence>
        {artistMenuOpen && (
          <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center">
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setArtistMenuOpen(false)}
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
                  <div className="w-11 h-11 rounded-full overflow-hidden shrink-0">
                    <Artwork src={heroArtwork} alt={artistData.name} className="w-full h-full" rounded="rounded-full" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-bold truncate">{artistData.name}</p>
                    <p className="text-xs text-white/60 truncate">{artistData.genre || 'Artist'}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setArtistMenuOpen(false)}
                  aria-label="Close menu"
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
                    setArtistMenuOpen(false);
                  }}
                  className="w-full h-12 px-3 rounded-xl hover:bg-white/10 flex items-center gap-3.5 text-sm font-medium text-left transition-colors"
                >
                  <AppIcon name="play" className="w-5 h-5 text-white/85" />
                  <span>Play Top Songs</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    handleShuffleArtist();
                    setArtistMenuOpen(false);
                  }}
                  className="w-full h-12 px-3 rounded-xl hover:bg-white/10 flex items-center gap-3.5 text-sm font-medium text-left transition-colors"
                >
                  <AppIcon name="shuffle" className="w-5 h-5 text-white/85" />
                  <span>Shuffle Artist</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    toggleFavoriteArtist(artistData);
                    setArtistMenuOpen(false);
                  }}
                  className="w-full h-12 px-3 rounded-xl hover:bg-white/10 flex items-center gap-3.5 text-sm font-medium text-left transition-colors"
                >
                  <AppIcon name="favorite" active={followed} className="w-5 h-5 text-white" />
                  <span>{followed ? 'Remove from Favorites' : 'Favorite Artist'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setArtistMenuOpen(false);
                    setInfoSheetOpen(true);
                  }}
                  className="w-full h-12 px-3 rounded-xl hover:bg-white/10 flex items-center gap-3.5 text-sm font-medium text-left transition-colors"
                >
                  <AppIcon name="account" className="w-5 h-5 text-white/85" />
                  <span>Artist Info</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setArtistMenuOpen(false);
                    triggerQuickSearch(artistData.name);
                  }}
                  className="w-full h-12 px-3 rounded-xl hover:bg-white/10 flex items-center gap-3.5 text-sm font-medium text-left transition-colors"
                >
                  <AppIcon name="search" className="w-5 h-5 text-white/85" />
                  <span>Search Full Catalog</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setArtistMenuOpen(false);
                    handleShareArtist();
                  }}
                  className="w-full h-12 px-3 rounded-xl hover:bg-white/10 flex items-center gap-3.5 text-sm font-medium text-left transition-colors"
                >
                  <AppIcon name="share" className="w-5 h-5 text-white/85" />
                  <span>Share Artist</span>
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
        context="artist"
        forceDarkSurface={true}
        contextQueue={tracks}
        onClose={() => setActionTrackState(null)}
        reduceMotion={Boolean(preferences.reduceMotion || preferences.reduceAnimation)}
      />
    </div>
  );
};
