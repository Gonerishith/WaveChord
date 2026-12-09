import React from 'react';

interface BrandIconProps {
  className?: string;
}

export const SpotifyBrandIcon: React.FC<BrandIconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
    <path d="M12 2C6.477 2 2 6.477 2 12s4.477 10 10 10 10-4.477 10-10S17.523 2 12 2zm4.586 14.424a.623.623 0 01-.857.207c-2.348-1.435-5.304-1.76-8.785-.964a.622.622 0 11-.277-1.215c3.809-.87 7.076-.496 9.712 1.115a.624.624 0 01.207.857zm1.224-2.722a.78.78 0 01-1.072.257c-2.687-1.652-6.785-2.131-9.965-1.166a.78.78 0 01-.452-1.493c3.632-1.102 8.147-.568 11.232 1.33a.78.78 0 01.257 1.072zm.105-2.835c-3.223-1.914-8.54-2.09-11.618-1.156a.935.935 0 11-.543-1.79c3.532-1.072 9.404-.865 13.115 1.338a.936.936 0 01-.954 1.608z" />
  </svg>
);

export const YouTubeMusicBrandIcon: React.FC<BrandIconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="10" fill="currentColor" opacity="0.16" />
    <circle cx="12" cy="12" r="9.25" stroke="currentColor" strokeWidth="1.5" />
    <circle cx="12" cy="12" r="6.1" stroke="currentColor" strokeWidth="1.2" opacity="0.72" />
    <path d="M10.2 9.25v5.5L15 12l-4.8-2.75z" fill="currentColor" />
  </svg>
);

export const ListenBrainzBrandIcon: React.FC<BrandIconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
    <path
      d="M11.4 3.4L5.2 7v10l6.2 3.6V3.4z"
      fill="currentColor"
      opacity="0.62"
    />
    <path
      d="M12.6 3.4L18.8 7v10l-6.2 3.6V3.4z"
      fill="currentColor"
    />
  </svg>
);

export const DiscordBrandIcon: React.FC<BrandIconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
    <path d="M19.54 5.33A16.4 16.4 0 0015.46 4a11.3 11.3 0 00-.52 1.07 15.2 15.2 0 00-5.88 0A11.3 11.3 0 008.54 4a16.4 16.4 0 00-4.08 1.33C1.88 9.22 1.18 13.02 1.53 16.77a16.6 16.6 0 005 2.55 12.1 12.1 0 001.07-1.74 10.7 10.7 0 01-1.68-.81c.14-.1.28-.21.41-.32a11.8 11.8 0 0011.34 0c.13.11.27.22.41.32-.54.32-1.1.59-1.68.81.31.61.67 1.19 1.07 1.74a16.6 16.6 0 005-2.55c.41-4.35-.7-8.12-2.93-11.44zM8.52 14.48c-.98 0-1.78-.9-1.78-2.01s.79-2.01 1.78-2.01c1 0 1.8.91 1.78 2.01 0 1.11-.79 2.01-1.78 2.01zm6.96 0c-.98 0-1.78-.9-1.78-2.01s.79-2.01 1.78-2.01c1 0 1.8.91 1.78 2.01 0 1.11-.78 2.01-1.78 2.01z" />
  </svg>
);

export const LastFmBrandIcon: React.FC<BrandIconProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
    <path d="M10.58 15.72l-.85-2.31s-1.38 1.54-3.44 1.54c-1.83 0-3.13-1.59-3.13-4.13 0-3.26 1.64-4.42 3.26-4.42 2.33 0 3.07 1.52 3.69 3.43l.85 2.65c.85 2.57 2.45 4.64 7.05 4.64 3.31 0 5.47-1.01 5.47-3.66 0-2.14-1.22-3.25-3.49-3.78l-1.69-.37c-1.17-.27-1.51-.74-1.51-1.54 0-.9.71-1.43 1.88-1.43 1.27 0 1.96.48 2.07 1.62l2.64-.32c-.21-2.38-1.85-3.36-4.56-3.36-2.38 0-4.71.9-4.71 3.79 0 1.8.87 2.94 3.07 3.47l1.8.43c1.35.32 1.8.87 1.8 1.64 0 .98-.95 1.38-2.75 1.38-2.67 0-3.79-1.4-4.42-3.34l-.87-2.65C11.9 6.66 10.42 4.3 6.38 4.3 2.78 4.3.52 6.63.52 10.94c0 4.08 2.09 6.28 5.61 6.28 2.92 0 4.45-1.5 4.45-1.5z" />
  </svg>
);
