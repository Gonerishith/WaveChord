import React from 'react';

/**
 * Single source of truth for the WaveChord Replay brand logo mark.
 * When the official transparent WaveChord logo asset is provided,
 * set this path (e.g. '/assets/wavechord-replay-logo.png') and it will
 * appear automatically in both Replay Stories and 1080x1920 exported posters.
 */
export const REPLAY_BRAND_LOGO_URL = '/assets/aistudio/IMG_20261213_112947_7d3f3736.png';

export const REPLAY_FONT_STACK =
  '"Figtree", "Plus Jakarta Sans", -apple-system, BlinkMacSystemFont, sans-serif';

export const ReplayCardLogo: React.FC<{ className?: string }> = ({
  className = 'h-[22px] w-auto object-contain shrink-0 opacity-95 drop-shadow-[0_1px_2px_rgba(0,0,0,0.38)]',
}) => (
  <img
    src={REPLAY_BRAND_LOGO_URL}
    alt="WaveChord"
    decoding="async"
    referrerPolicy="no-referrer"
    className={className}
  />
);

interface ReplayBrandMarkProps {
  logoSrc?: string | null;
  className?: string;
}

export const ReplayBrandMark: React.FC<ReplayBrandMarkProps> = ({
  logoSrc = REPLAY_BRAND_LOGO_URL,
  className = '',
}) => {
  return (
    <span
      className={`inline-flex items-center gap-2 !text-white select-none whitespace-nowrap shrink-0 ${className}`}
    >
      {logoSrc ? (
        <img
          src={logoSrc}
          alt="WaveChord"
          decoding="async"
          referrerPolicy="no-referrer"
          className="h-[22px] w-auto object-contain shrink-0 drop-shadow-[0_1px_3px_rgba(0,0,0,0.45)]"
        />
      ) : null}
      <span
        className="text-[17px] font-extrabold tracking-[-0.02em] leading-none !text-white drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)]"
        style={{ fontFamily: REPLAY_FONT_STACK }}
      >
        WaveChord
      </span>
    </span>
  );
};

export function drawReplayBrandOnCanvas(
  ctx: CanvasRenderingContext2D,
  options: {
    rightX: number;
    baselineY: number;
    fontSize?: number;
    logoImage?: HTMLImageElement | null;
  }
): void {
  const { rightX, baselineY, fontSize = 36, logoImage } = options;
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.38)';
  ctx.shadowBlur = 8;
  ctx.shadowOffsetY = 2;

  ctx.font = `800 ${fontSize}px ${REPLAY_FONT_STACK}`;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'right';
  ctx.textBaseline = 'alphabetic';
  const wordmark = 'WaveChord';
  ctx.fillText(wordmark, rightX, baselineY);

  if (logoImage && logoImage.naturalWidth > 0 && logoImage.naturalHeight > 0) {
    const wordWidth = ctx.measureText(wordmark).width;
    const targetH = Math.round(fontSize * 1.15);
    const targetW = Math.round((logoImage.naturalWidth / logoImage.naturalHeight) * targetH);
    const gap = Math.round(fontSize * 0.36);
    const logoX = rightX - wordWidth - gap - targetW;
    const logoY = baselineY - Math.round(targetH * 0.84);
    ctx.drawImage(logoImage, logoX, logoY, targetW, targetH);
  }
  ctx.restore();
}
