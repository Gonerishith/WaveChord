import React, { useEffect, useState } from 'react';
import { Disc3 } from 'lucide-react';

interface ArtworkProps {
  src?: string;
  alt: string;
  className?: string;
  iconSize?: number;
  rounded?: string;
}

export const Artwork: React.FC<ArtworkProps> = React.memo(({
  src,
  alt,
  className = 'w-full h-full',
  iconSize = 24,
  rounded = 'rounded-xl',
}) => {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const showFallback = !src || failed;
  const cropYtLetterbox = Boolean(
    src && /i\.ytimg\.com\/vi(?:_webp)?\/[^/]+\/(?:hqdefault|sddefault|default)\.(?:jpg|webp)/i.test(src)
  );

  return (
    <div
      className={`relative overflow-hidden bg-zinc-200/80 dark:bg-white/[0.06] select-none after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:ring-1 after:ring-inset after:ring-black/[0.06] dark:after:ring-white/[0.09] ${rounded} ${className}`}
    >
      {!showFallback ? (
        <img
          src={src}
          alt={alt}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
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
