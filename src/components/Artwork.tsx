import React, { useEffect, useMemo, useState } from 'react';
import { Disc3 } from 'lucide-react';
import { mediaCache } from '../lib/mediaCache';

interface ArtworkProps {
  src?: string;
  fallbackUrls?: string[];
  alt: string;
  className?: string;
  iconSize?: number;
  rounded?: string;
  imgKey?: string;
}

// Derive prioritized artwork candidate list so thumbnails step through YouTube maxres->sd->hq and last-resort fallbacks
function buildArtworkCandidates(src?: string, fallbackUrls?: string[]): string[] {
  const candidates: string[] = [];
  const pushUnique = (u?: string) => {
    const clean = (u || '').trim();
    if (clean && !candidates.includes(clean)) candidates.push(clean);
  };

  pushUnique(src);
  if (src) {
    const ytMatch = src.match(/i\.ytimg\.com\/vi(?:_webp)?\/([a-zA-Z0-9_-]{11})\//i);
    if (ytMatch) {
      const id = ytMatch[1];
      pushUnique(`https://i.ytimg.com/vi/${id}/maxresdefault.jpg`);
      pushUnique(`https://i.ytimg.com/vi/${id}/sddefault.jpg`);
      pushUnique(`https://i.ytimg.com/vi/${id}/hqdefault.jpg`);
    }
  }
  if (Array.isArray(fallbackUrls)) {
    for (const fb of fallbackUrls) pushUnique(fb);
  }
  return candidates;
}

export const Artwork: React.FC<ArtworkProps> = React.memo(({
  src,
  fallbackUrls,
  alt,
  className = 'w-full h-full',
  iconSize = 24,
  rounded = 'rounded-xl',
  imgKey,
}) => {
  const fallbackKey = Array.isArray(fallbackUrls) ? fallbackUrls.join('|') : '';
  const candidates = useMemo(
    () => buildArtworkCandidates(src, fallbackUrls),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [src, fallbackKey]
  );

  // Track active candidate index and reset whenever track/src changes
  const [candidateIdx, setCandidateIdx] = useState(0);
  const [exhausted, setExhausted] = useState(false);
  const [cacheEpoch, setCacheEpoch] = useState<number>(() => mediaCache.getImageCacheVersion());

  useEffect(() => {
    setCandidateIdx(0);
    setExhausted(false);
  }, [src, imgKey, fallbackKey]);

  useEffect(() => {
    return mediaCache.subscribeImageCacheVersion((nextVersion) => {
      setCandidateIdx(0);
      setExhausted(false);
      setCacheEpoch(nextVersion);
    });
  }, []);

  const displayedSrc = candidates[candidateIdx];
  const showFallback = !displayedSrc || exhausted;
  const cropYtLetterbox = Boolean(
    displayedSrc && /i\.ytimg\.com\/vi(?:_webp)?\/[^/]+\/(?:hqdefault|sddefault|default)\.(?:jpg|webp)/i.test(displayedSrc)
  );
  const isLocalOrInlineArtwork = Boolean(
    displayedSrc && (displayedSrc.startsWith('data:') || displayedSrc.startsWith('blob:'))
  );
  const effectiveKey = isLocalOrInlineArtwork
    ? `${imgKey ?? src ?? 'art'}_${candidateIdx}`
    : `${imgKey ?? src ?? 'art'}_${candidateIdx}_v${cacheEpoch}`;

  const advanceCandidate = () => {
    if (candidateIdx + 1 < candidates.length) {
      setCandidateIdx((prev) => prev + 1);
    } else {
      setExhausted(true);
    }
  };

  return (
    <div
      className={`relative overflow-hidden bg-zinc-200/80 dark:bg-white/[0.06] select-none after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:ring-1 after:ring-inset after:ring-black/[0.06] dark:after:ring-white/[0.09] ${rounded} ${className}`}
    >
      {!showFallback ? (
        <img
          key={effectiveKey}
          src={displayedSrc}
          alt={alt}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onLoad={(e) => {
            const loaded = e.currentTarget.currentSrc || e.currentTarget.src;
            if (/i\.ytimg\.com/i.test(loaded) && e.currentTarget.naturalWidth <= 120) {
              advanceCandidate();
              return;
            }
            if (!isLocalOrInlineArtwork && displayedSrc) {
              mediaCache.cacheArtworkUrlInBackground(displayedSrc);
            }
          }}
          onError={advanceCandidate}
          className={`w-full h-full object-cover transition-transform duration-500 ${
            cropYtLetterbox ? 'scale-[1.36]' : ''
          }`}
        />
      ) : (
        <div className="w-full h-full flex flex-col items-center justify-center bg-gradient-to-br from-zinc-200/90 via-zinc-100/90 to-zinc-300/80 dark:from-white/[0.08] dark:via-white/[0.03] dark:to-black/40 text-zinc-500 dark:text-white/45">
          <Disc3 style={{ width: iconSize, height: iconSize }} className="opacity-70" />
        </div>
      )}
    </div>
  );
});

Artwork.displayName = 'Artwork';


