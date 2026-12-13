import React, { useEffect, useId, useMemo, useState } from 'react';
import { Disc3, User as UserIcon } from 'lucide-react';
import { WAVECHORD_HEADER_DARK_LOGO } from '../../lib/homeHeader';
import type { SimilarArtistCircle, TopPickCardModel } from '../../lib/topPicksCards';
import { AutoMarqueeText } from '../AutoMarqueeText';

interface TopPicksCarouselProps {
  cards: TopPickCardModel[];
  loading: boolean;
  onSelectCard: (card: TopPickCardModel) => void;
  reduceMotion?: boolean;
}

const CARD_SIZE_CLASSES =
  'w-[63.5vw] min-w-[228px] max-w-[258px] sm:w-[250px] lg:w-[266px] aspect-[3/4] shrink-0 snap-start rounded-[20px]';

function buildPhotoCandidateChain(primary?: string, fallbacks?: string[]): string[] {
  const list: string[] = [];
  const push = (u?: string) => {
    const clean = String(u || '').trim();
    if (clean && !list.includes(clean)) list.push(clean);
  };
  push(primary);
  if (primary) {
    const yt = primary.match(/i\.ytimg\.com\/vi(?:_webp)?\/([a-zA-Z0-9_-]{11})\//i);
    if (yt) {
      const vid = yt[1];
      push(`https://i.ytimg.com/vi/${vid}/maxresdefault.jpg`);
      push(`https://i.ytimg.com/vi/${vid}/sddefault.jpg`);
      push(`https://i.ytimg.com/vi/${vid}/hqdefault.jpg`);
    }
  }
  if (Array.isArray(fallbacks)) {
    for (const f of fallbacks) push(f);
  }
  return list;
}

const TopPickPhotoLayer: React.FC<{
  src: string;
  fallbackUrls?: string[];
  alt: string;
  objectPosition?: 'center' | 'top';
  fallbackKind: 'release' | 'artist';
}> = ({ src, fallbackUrls, alt, objectPosition = 'center', fallbackKind }) => {
  const fallbackKey = fallbackUrls?.join('|') || '';
  const candidates = useMemo(
    () => buildPhotoCandidateChain(src, fallbackUrls),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [src, fallbackKey]
  );
  const [idx, setIdx] = useState(0);
  const [exhausted, setExhausted] = useState(false);

  useEffect(() => {
    setIdx(0);
    setExhausted(false);
  }, [src, fallbackKey]);

  const currentSrc = candidates[idx];
  const isYtLetterbox = Boolean(
    currentSrc &&
      /i\.ytimg\.com\/vi(?:_webp)?\/[^/]+\/(?:hqdefault|sddefault|default)\.(?:jpg|webp)/i.test(
        currentSrc
      )
  );

  const advance = () => {
    if (idx + 1 < candidates.length) {
      setIdx((prev) => prev + 1);
    } else {
      setExhausted(true);
    }
  };

  if (!currentSrc || exhausted) {
    return (
      <div className="absolute inset-0 bg-gradient-to-br from-zinc-800 via-zinc-900 to-black flex items-center justify-center text-white/35">
        {fallbackKind === 'artist' ? (
          <UserIcon className="w-12 h-12" />
        ) : (
          <Disc3 className="w-12 h-12" />
        )}
      </div>
    );
  }

  return (
    <img
      key={`${currentSrc}_${idx}`}
      src={currentSrc}
      alt={alt}
      loading="lazy"
      decoding="async"
      draggable={false}
      referrerPolicy="no-referrer"
      onLoad={(e) => {
        const loaded = e.currentTarget.currentSrc || e.currentTarget.src;
        if (/i\.ytimg\.com/i.test(loaded) && e.currentTarget.naturalWidth <= 120) {
          advance();
        }
      }}
      onError={advance}
      className={`absolute inset-0 w-full h-full object-cover ${
        objectPosition === 'top' ? 'object-top' : 'object-center'
      } transition-transform duration-500 group-hover:scale-[1.035] ${
        isYtLetterbox ? 'scale-[1.36]' : ''
      }`}
    />
  );
};

const SimilarArtistPortraitCircle: React.FC<{
  portrait: SimilarArtistCircle;
  className: string;
}> = ({ portrait, className }) => {
  const [failed, setFailed] = useState(false);
  const initial = (portrait.name || '?').trim().charAt(0).toUpperCase();

  return (
    <div
      className={`absolute rounded-full overflow-hidden bg-black/20 shadow-[0_10px_24px_rgba(0,0,0,0.22)] ring-1 ring-white/10 ${className}`}
    >
      {!failed && portrait.artwork ? (
        <img
          src={portrait.artwork}
          alt={portrait.name}
          loading="lazy"
          decoding="async"
          draggable={false}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover object-top"
        />
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-black/30 text-white/85 font-display font-bold text-lg">
          {initial}
        </div>
      )}
    </div>
  );
};

const SimilarArtistsCollage: React.FC<{
  portraits: SimilarArtistCircle[];
  theme: 'green' | 'teal';
}> = ({ portraits, theme }) => {
  const bgStyle: React.CSSProperties =
    theme === 'green'
      ? { background: 'linear-gradient(180deg, #17A114 0%, #0E8A0D 100%)' }
      : { background: 'linear-gradient(180deg, #0E8F96 0%, #087279 100%)' };

  const primary = portraits[0];
  const secondary = portraits[1];
  const tertiary = portraits[2];

  return (
    <div className="absolute inset-0 overflow-hidden" style={bgStyle}>
      {/* Upper portrait collage region matching reference layout */}
      <div className="absolute inset-x-0 top-0 h-[72%] pointer-events-none">
        {primary && (
          <SimilarArtistPortraitCircle
            portrait={primary}
            className="w-[51%] aspect-square top-[8%] left-[12%]"
          />
        )}
        {secondary && (
          <SimilarArtistPortraitCircle
            portrait={secondary}
            className={
              tertiary
                ? 'w-[32%] aspect-square top-[39%] right-[8.5%]'
                : 'w-[35%] aspect-square top-[43%] right-[12%]'
            }
          />
        )}
        {tertiary && (
          <SimilarArtistPortraitCircle
            portrait={tertiary}
            className="w-[27.5%] aspect-square top-[56%] left-[32.5%]"
          />
        )}
      </div>
      <div
        aria-hidden="true"
        className="absolute inset-x-0 bottom-0 h-[36%] bg-gradient-to-t from-black/22 via-black/5 to-transparent pointer-events-none"
      />
    </div>
  );
};

const StationGraphicSvg: React.FC<{
  theme: 'rose_orange' | 'indigo_teal';
}> = ({ theme }) => {
  const uid = useId().replace(/:/g, '');

  if (theme === 'rose_orange') {
    return (
      <svg
        viewBox="0 0 300 400"
        preserveAspectRatio="xMidYMid slice"
        className="absolute inset-0 w-full h-full pointer-events-none"
        aria-hidden="true"
      >
        <defs>
          <linearGradient id={`st-ro-base-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
            <stop offset="0%" stopColor="#EC1E6B" />
            <stop offset="55%" stopColor="#EB2555" />
            <stop offset="100%" stopColor="#E11D48" />
          </linearGradient>
          <linearGradient id={`st-ro-sheen-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
            <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
            <stop offset="35%" stopColor="#FFFFFF" stopOpacity="0.16" />
            <stop offset="70%" stopColor="#FFFFFF" stopOpacity="0.03" />
            <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
          </linearGradient>
        </defs>
        <rect width="300" height="400" fill={`url(#st-ro-base-${uid})`} />
        <polygon points="0,-55 300,192 0,435" fill="#F03D63" opacity="0.95" />
        <polygon points="0,-10 246,192 0,394" fill="#F4495A" />
        <polygon points="0,35 190,192 0,348" fill="#F75E43" />
        <polygon points="0,78 134,192 0,305" fill="#F9732E" />
        <polygon points="0,122 80,192 0,262" fill="#FB8924" />
        <rect width="300" height="400" fill={`url(#st-ro-sheen-${uid})`} />
      </svg>
    );
  }

  return (
    <svg
      viewBox="0 0 300 400"
      preserveAspectRatio="xMidYMid slice"
      className="absolute inset-0 w-full h-full pointer-events-none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`st-it-base-${uid}`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor="#0D9488" />
          <stop offset="55%" stopColor="#0E9F8C" />
          <stop offset="100%" stopColor="#14B8A6" />
        </linearGradient>
        <linearGradient id={`st-it-sheen-${uid}`} x1="0%" y1="0%" x2="100%" y2="0%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0" />
          <stop offset="30%" stopColor="#818CF8" stopOpacity="0.12" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>
      <rect width="300" height="400" fill={`url(#st-it-base-${uid})`} />
      <polygon points="0,-180 300,192 0,560" fill="#0B7B9C" />
      <polygon points="0,-120 278,192 0,504" fill="#0E63A6" />
      <polygon points="0,-60 250,192 0,444" fill="#1A48A8" />
      <polygon points="0,-5 220,192 0,390" fill="#2A2F9E" />
      <polygon points="0,48 186,192 0,336" fill="#3B1D8C" />
      <polygon points="0,98 148,192 0,286" fill="#46187E" />
      <rect width="300" height="400" fill={`url(#st-it-sheen-${uid})`} />
    </svg>
  );
};

const MoodConcentricGraphic: React.FC<{ accentBg: string }> = ({ accentBg }) => {
  return (
    <div
      className="absolute inset-0 overflow-hidden pointer-events-none"
      style={{
        backgroundColor: accentBg,
        backgroundImage:
          'linear-gradient(180deg, rgba(255,255,255,0.06) 0%, rgba(0,0,0,0.12) 100%)',
      }}
    >
      <svg
        viewBox="0 0 300 400"
        preserveAspectRatio="xMidYMid slice"
        className="w-full h-full"
        aria-hidden="true"
      >
        <circle
          cx="150"
          cy="146"
          r="128"
          fill="none"
          stroke="rgba(255,255,255,0.22)"
          strokeWidth="2.5"
        />
        <circle
          cx="150"
          cy="146"
          r="98"
          fill="none"
          stroke="rgba(255,255,255,0.76)"
          strokeWidth="3.2"
        />
        <circle
          cx="150"
          cy="146"
          r="66"
          fill="none"
          stroke="rgba(255,255,255,0.84)"
          strokeWidth="3.2"
        />
        <circle
          cx="150"
          cy="146"
          r="34"
          fill="none"
          stroke="rgba(255,255,255,0.90)"
          strokeWidth="3.2"
        />
      </svg>
    </div>
  );
};

export const TopPicksCarousel: React.FC<TopPicksCarouselProps> = ({
  cards,
  loading,
  onSelectCard,
  reduceMotion = false,
}) => {
  if (loading) {
    return (
      <div className="flex gap-3 overflow-x-auto no-scrollbar -mx-5 px-5 sm:mx-0 sm:px-0 scroll-px-5 sm:scroll-px-0 pb-1">
        {[0, 1, 2].map((i) => (
          <div key={i} className={`${CARD_SIZE_CLASSES} wc-glass-skeleton`} />
        ))}
      </div>
    );
  }

  if (cards.length === 0) return null;

  return (
    <div className="flex gap-3 overflow-x-auto snap-x snap-mandatory touch-pan-x no-scrollbar -mx-5 px-5 sm:mx-0 sm:px-0 scroll-px-5 sm:scroll-px-0 pb-1">
      {cards.map((card) => {
        const showWaveChordBadge =
          card.cardType === 'similar_artists' ||
          card.cardType === 'station' ||
          card.cardType === 'mood';

        return (
          <button
            key={card.id}
            type="button"
            onClick={() => onSelectCard(card)}
            aria-label={`${card.eyebrow}: ${card.title}`}
            className={`group relative ${CARD_SIZE_CLASSES} overflow-hidden bg-zinc-900 cursor-pointer ring-1 ring-inset ring-black/[0.07] dark:ring-white/[0.12] shadow-[0_14px_30px_-14px_rgba(0,0,0,0.28)] dark:shadow-[0_18px_36px_-14px_rgba(0,0,0,0.75)] transition-transform duration-200 active:scale-[0.98] select-none text-left`}
          >
            {/* Card Backdrop Artwork / Graphic */}
            {card.cardType === 'release' && (
              <>
                <TopPickPhotoLayer
                  src={card.artwork}
                  fallbackUrls={card.fallbackUrls}
                  alt={card.title}
                  objectPosition="center"
                  fallbackKind="release"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[58%] bg-gradient-to-t from-black/88 via-black/45 to-transparent pointer-events-none"
                />
              </>
            )}

            {card.cardType === 'artist' && (
              <>
                <TopPickPhotoLayer
                  src={card.artwork}
                  fallbackUrls={card.fallbackUrls}
                  alt={card.title}
                  objectPosition="top"
                  fallbackKind="artist"
                />
                <div
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[56%] bg-gradient-to-t from-black/88 via-black/42 to-transparent pointer-events-none"
                />
              </>
            )}

            {card.cardType === 'similar_artists' && (
              <SimilarArtistsCollage portraits={card.portraits} theme={card.theme} />
            )}

            {card.cardType === 'station' && (
              <>
                <StationGraphicSvg theme={card.theme} />
                <div
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[42%] bg-gradient-to-t from-black/28 via-black/8 to-transparent pointer-events-none"
                />
              </>
            )}

            {card.cardType === 'mood' && (
              <>
                <MoodConcentricGraphic accentBg={card.accentBg} />
                <div
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-[40%] bg-gradient-to-t from-black/22 via-black/5 to-transparent pointer-events-none"
                />
              </>
            )}

            {/* Official WaveChord White Headphones Brand Mark on editorial graphic cards */}
            {showWaveChordBadge && (
              <img
                src={WAVECHORD_HEADER_DARK_LOGO}
                alt=""
                aria-hidden="true"
                decoding="async"
                draggable={false}
                className="absolute top-3.5 right-3.5 h-[19px] sm:h-[20px] w-auto object-contain pointer-events-none select-none opacity-95 drop-shadow-[0_1px_4px_rgba(0,0,0,0.22)]"
              />
            )}

            {/* Bottom-Left Editorial Text Stack */}
            <div className="absolute inset-x-0 bottom-0 px-4 pb-4 pt-6 flex flex-col justify-end text-left pointer-events-none min-w-0 overflow-hidden">
              <AutoMarqueeText
                as="span"
                text={card.eyebrow}
                resetKey={`${card.id}_eye`}
                reduceMotion={reduceMotion}
                className="font-sans text-[13px] font-medium leading-[1.25] tracking-[-0.005em] text-white/88 drop-shadow-[0_1px_2px_rgba(0,0,0,0.38)]"
              />
              <AutoMarqueeText
                as="h3"
                text={card.title}
                resetKey={card.id}
                reduceMotion={reduceMotion}
                containerClassName="mt-0.5"
                className="font-display text-[19px] sm:text-[20px] font-bold leading-[1.16] tracking-[-0.015em] text-white drop-shadow-[0_1px_3px_rgba(0,0,0,0.45)]"
              />
              {card.subtitle && (
                <AutoMarqueeText
                  as="p"
                  text={card.subtitle}
                  resetKey={`${card.id}_sub`}
                  reduceMotion={reduceMotion}
                  containerClassName="mt-1"
                  className="font-sans text-[12.5px] font-normal leading-[1.3] text-white/88 drop-shadow-[0_1px_2px_rgba(0,0,0,0.38)]"
                />
              )}
            </div>
          </button>
        );
      })}
    </div>
  );
};
