import React from 'react';

export type AppIconName =
  // Now Playing
  | 'play'
  | 'pause'
  | 'previous'
  | 'next'
  | 'lyrics'
  | 'queue'
  | 'audio-output'
  | 'phone-device'
  | 'earbuds'
  | 'headphones'
  | 'wired-earphones'
  | 'cast'
  | 'external-speaker'
  | 'audio-pipeline'
  | 'favorite'
  | 'favorite-circle'
  | 'dislike'
  | 'shuffle'
  | 'repeat'
  | 'repeat-one'
  | 'autoplay'
  | 'volume'
  | 'volume-low'
  | 'mute'
  | 'more'
  | 'crossfade'
  | 'automix'
  | 'lossless'
  | 'dolby-atmos'
  // Library and actions
  | 'playlist'
  | 'collaborative-playlist'
  | 'add'
  | 'add-box'
  | 'remove'
  | 'remove-box'
  | 'download'
  | 'downloaded'
  | 'cloud-download'
  | 'cloud-unavailable'
  | 'unavailable'
  | 'sort-filter'
  | 'explicit'
  | 'history'
  | 'share'
  | 'camera'
  | 'check'
  | 'check-circle'
  // Navigation and Settings
  | 'home'
  | 'explore'
  | 'radio'
  | 'library'
  | 'search'
  | 'settings'
  | 'account'
  | 'back'
  | 'forward'
  | 'down'
  | 'close'
  | 'wifi'
  | 'mobile-data'
  | 'audio-sources'
  | 'storage';

export interface AppIconProps {
  name: AppIconName;
  className?: string;
  filled?: boolean;
  active?: boolean;
  strokeWidth?: number;
  title?: string;
}

export const AppIcon: React.FC<AppIconProps> = ({
  name,
  className = 'w-5 h-5',
  filled: filledProp = false,
  active = false,
  strokeWidth = 1.9,
  title,
}) => {
  const filled = filledProp || active;
  switch (name) {
    /* ========================================================================
     * NOW PLAYING & TRANSPORT
     * ====================================================================== */
    case 'play':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden={!title}>
          {title && <title>{title}</title>}
          <path d="M6.4 4.35c0-1.18 1.3-1.9 2.31-1.29l11.45 6.96c.97.59.97 2 0 2.58L8.71 19.56c-1.01.61-2.31-.11-2.31-1.29V4.35Z" />
        </svg>
      );

    case 'pause':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden={!title}>
          {title && <title>{title}</title>}
          <rect x="5.5" y="3.8" width="4.5" height="16.4" rx="2" />
          <rect x="14" y="3.8" width="4.5" height="16.4" rx="2" />
        </svg>
      );

    case 'previous':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden={!title}>
          {title && <title>{title}</title>}
          <path d="M11.15 11.12a1.1 1.1 0 0 0 0 1.76l8.15 6.18c.72.55 1.75.03 1.75-.88V5.82c0-.91-1.03-1.43-1.75-.88l-8.15 6.18Z" />
          <path d="M2.65 11.12a1.1 1.1 0 0 0 0 1.76l8.15 6.18c.72.55 1.75.03 1.75-.88V5.82c0-.91-1.03-1.43-1.75-.88l-8.15 6.18Z" />
        </svg>
      );

    case 'next':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden={!title}>
          {title && <title>{title}</title>}
          <path d="M12.85 12.88a1.1 1.1 0 0 0 0-1.76L4.7 4.94C3.98 4.39 2.95 4.91 2.95 5.82v12.36c0 .91 1.03 1.43 1.75.88l8.15-6.18Z" />
          <path d="M21.35 12.88a1.1 1.1 0 0 0 0-1.76l-8.15-6.18c-.72-.55-1.75-.03-1.75.88v12.36c0 .91 1.03 1.43 1.75.88l8.15-6.18Z" />
        </svg>
      );

    case 'lyrics':
      // Apple Music quotation-mark speech bubble (Screenshots 2, 3, 6)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path
            fill={filled ? 'currentColor' : 'none'}
            fillOpacity={filled ? 0.16 : 0}
            d="M4.5 5.2h15a2.3 2.3 0 0 1 2.3 2.3v8.2a2.3 2.3 0 0 1-2.3 2.3h-8.4l-4.2 3.3v-3.3H4.5a2.3 2.3 0 0 1-2.3-2.3V7.5a2.3 2.3 0 0 1 2.3-2.3Z"
          />
          {/* Left quote mark */}
          <path
            fill="currentColor"
            stroke="none"
            d="M8.6 9.1c.95 0 1.65.72 1.65 1.75 0 1.38-.95 2.48-2.3 3.02l-.45-.78c.82-.42 1.25-.96 1.32-1.56-.12.04-.26.07-.42.07-.78 0-1.35-.56-1.35-1.28 0-.72.62-1.22 1.55-1.22Zm5.6 0c.95 0 1.65.72 1.65 1.75 0 1.38-.95 2.48-2.3 3.02l-.45-.78c.82-.42 1.25-.96 1.32-1.56-.12.04-.26.07-.42.07-.78 0-1.35-.56-1.35-1.28 0-.72.62-1.22 1.55-1.22Z"
          />
        </svg>
      );

    case 'queue':
      // Three horizontal lines with leading dots (Screenshot 5)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth + 0.25}
          strokeLinecap="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <circle cx="4.2" cy="6.2" r="1.45" fill="currentColor" stroke="none" />
          <line x1="8.5" y1="6.2" x2="20.5" y2="6.2" />
          <circle cx="4.2" cy="12" r="1.45" fill="currentColor" stroke="none" />
          <line x1="8.5" y1="12" x2="20.5" y2="12" />
          <circle cx="4.2" cy="17.8" r="1.45" fill="currentColor" stroke="none" />
          <line x1="8.5" y1="17.8" x2="20.5" y2="17.8" />
        </svg>
      );

    case 'audio-output':
      // Concentric audio broadcast waves with output speaker triangle (Screenshot 2 & 3)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="M6.3 15.8a7.5 7.5 0 1 1 11.4 0" />
          <path d="M8.8 13.4a4.2 4.2 0 1 1 6.4 0" />
          <circle cx="12" cy="10.8" r="1.2" fill="currentColor" stroke="none" />
          <path
            fill="currentColor"
            stroke="none"
            d="M12 14.3 7.6 20c-.38.5-.02 1.2.61 1.2h7.58c.63 0 .99-.7.61-1.2L12 14.3Z"
          />
        </svg>
      );

    case 'phone-device':
      // Clean rounded smartphone symbol (BitCard Audio Output row 1)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <rect x="6.8" y="2.8" width="10.4" height="18.4" rx="2.5" />
          <rect x="8.8" y="4.9" width="6.4" height="11.8" rx="0.9" strokeWidth={1.25} opacity={0.85} />
          <line x1="10.7" y1="18.7" x2="13.3" y2="18.7" strokeWidth={1.8} />
        </svg>
      );

    case 'earbuds':
      // Twin stem wireless earbuds symbol (Apple Music AirPods / BitChord Nord Buds glyph)
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden={!title}>
          {title && <title>{title}</title>}
          {/* Left wireless earbud */}
          <path d="M6.65 5.2A3.15 3.15 0 0 0 3.5 8.35v1.05a3.15 3.15 0 0 0 2.65 3.11l.32.04v6.25a1.25 1.25 0 0 0 2.5 0V8.2A3.05 3.05 0 0 0 6.65 5.2Zm-1.2 4.1a.95.95 0 1 1 0-1.9.95.95 0 0 1 0 1.9Z" />
          {/* Right wireless earbud */}
          <path d="M17.35 5.2A3.05 3.05 0 0 0 15.03 8.2v10.6a1.25 1.25 0 0 0 2.5 0v-6.25l.32-.04A3.15 3.15 0 0 0 20.5 9.4V8.35a3.15 3.15 0 0 0-3.15-3.15Zm1.2 4.1a.95.95 0 1 1 0-1.9.95.95 0 0 1 0 1.9Z" />
        </svg>
      );

    case 'headphones':
      // Rounded over-ear headphones symbol
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="M4.2 14.2V12a7.8 7.8 0 0 1 15.6 0v2.2" />
          <rect x="3.4" y="12.6" width="3.9" height="6.8" rx="1.95" fill="currentColor" />
          <rect x="16.7" y="12.6" width="3.9" height="6.8" rx="1.95" fill="currentColor" />
        </svg>
      );

    case 'wired-earphones':
      // Wired headphones / USB-C / 3.5mm audio symbol
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="M4.6 12.6V11a7.4 7.4 0 0 1 14.8 0v1.6" />
          <rect x="3.8" y="11.6" width="3.5" height="6" rx="1.7" fill="currentColor" />
          <rect x="16.7" y="11.6" width="3.5" height="6" rx="1.7" fill="currentColor" />
          <path d="M5.55 17.6v1.4a2.2 2.2 0 0 0 2.2 2.2h3.15" />
          <circle cx="12.2" cy="21.2" r="1.15" fill="currentColor" stroke="none" />
        </svg>
      );

    case 'cast':
      // Chromecast display + bottom-left radiating waves (BitCard Cast row)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="M3.2 8.7V6.6a2.1 2.1 0 0 1 2.1-2.1h13.4a2.1 2.1 0 0 1 2.1 2.1v10.8a2.1 2.1 0 0 1-2.1 2.1h-4.7" />
          <path d="M3.2 12.2a7.5 7.5 0 0 1 7.5 7.5" />
          <path d="M3.2 15.8a3.9 3.9 0 0 1 3.9 3.9" />
          <circle cx="3.6" cy="19.3" r="1.05" fill="currentColor" stroke="none" />
        </svg>
      );

    case 'external-speaker':
      // Clean rounded speaker symbol
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <rect x="5.8" y="3.2" width="12.4" height="17.6" rx="3.1" />
          <circle cx="12" cy="7.8" r="1.15" fill="currentColor" stroke="none" />
          <circle cx="12" cy="14.5" r="3.1" />
        </svg>
      );

    case 'audio-pipeline':
      // 5 vertical symmetric waveform bars (BitCard Audio Pipeline row)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={2.2}
          strokeLinecap="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <line x1="5" y1="9.4" x2="5" y2="14.6" />
          <line x1="8.5" y1="6.6" x2="8.5" y2="17.4" />
          <line x1="12" y1="4" x2="12" y2="20" />
          <line x1="15.5" y1="6.6" x2="15.5" y2="17.4" />
          <line x1="19" y1="9.4" x2="19" y2="14.6" />
        </svg>
      );

    case 'favorite':
      // Outlined star when inactive, filled star when active (Screenshot 5)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill={filled ? 'currentColor' : 'none'}
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="m12 3.1 2.66 5.4 5.96.86-4.31 4.2 1.02 5.94L12 16.7l-5.33 2.8 1.02-5.94-4.31-4.2 5.96-.86L12 3.1Z" />
        </svg>
      );

    case 'favorite-circle':
      // Circle with star inside (Screenshot 5)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <circle
            cx="12"
            cy="12"
            r="9.2"
            fill={filled ? 'currentColor' : 'none'}
            fillOpacity={filled ? 0.18 : 0}
          />
          <path
            fill="currentColor"
            stroke="none"
            d="m12 6.6 1.62 3.28 3.62.53-2.62 2.55.62 3.61L12 14.86l-3.24 1.71.62-3.61-2.62-2.55 3.62-.53L12 6.6Z"
          />
        </svg>
      );

    case 'dislike':
      // Rounded thumbs-down (Screenshot 5 row 6)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill={filled ? 'currentColor' : 'none'}
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="M17 3.8h2.4a1.6 1.6 0 0 1 1.6 1.6v6.8a1.6 1.6 0 0 1-1.6 1.6H17M14.5 14v4.2a2.6 2.6 0 0 1-2.6 2.6l-.7-.15V14.8l-5.6-.02a2.4 2.4 0 0 1-2.36-2.85l1.15-6.1A2.4 2.4 0 0 1 6.75 3.8h7.75v10.2Z" />
        </svg>
      );

    case 'shuffle':
      // Crossing rounded arrows (Screenshot 3 row 4)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="M3.5 7h3.2c1.8 0 3.1.9 4.5 2.8l3.1 4.4c1.4 1.9 2.7 2.8 4.5 2.8h1.7" />
          <path d="m18 14.3 2.7 2.7-2.7 2.7" />
          <path d="M3.5 17h3.2c1.8 0 3.1-.9 4.5-2.8l3.1-4.4C15.7 7.9 17 7 18.8 7h1.7" />
          <path d="M18 4.3 20.7 7 18 9.7" />
        </svg>
      );

    case 'repeat':
      // Rounded loop arrows (Screenshot 3 row 5)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="m17 3.8 3 3-3 3" />
          <path d="M4 11.5V9.8a3 3 0 0 1 3-3h13" />
          <path d="m7 20.2-3-3 3-3" />
          <path d="M20 12.5v1.7a3 3 0 0 1-3 3H4" />
        </svg>
      );

    case 'repeat-one':
      // Rounded loop arrows with 1 in top-right (Screenshot 3 row 6)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="m14.2 3.8 2.6 2.6-2.6 2.6" />
          <path d="M4 11.5V9.4a3 3 0 0 1 3-3h9.8" />
          <path d="m7 20.2-3-3 3-3" />
          <path d="M20 12.5v1.7a3 3 0 0 1-3 3H4" />
          <path d="M19.8 4.5v5.2M18.4 5.7l1.4-1.2" strokeWidth={1.8} />
        </svg>
      );

    case 'autoplay':
      // Infinity symbol (Screenshot 5 bottom row)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          {filled && (
            <circle cx="12" cy="12" r="10.2" fill="currentColor" fillOpacity={0.18} stroke="none" />
          )}
          <path d="M12 12c-1.8-2.4-3.6-3.5-5.3-3.5a3.5 3.5 0 1 0 0 7c1.7 0 3.5-1.1 5.3-3.5Zm0 0c1.8 2.4 3.6 3.5 5.3 3.5a3.5 3.5 0 1 0 0-7c-1.7 0-3.5 1.1-5.3 3.5Z" />
        </svg>
      );

    case 'volume':
      // Filled speaker with sound waves (Screenshot 4 row 4)
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden={!title}>
          {title && <title>{title}</title>}
          <path
            fill="currentColor"
            d="M3.5 9.6h3.3l4.2-3.7c.64-.56 1.65-.1 1.65.75v10.7c0 .85-1.01 1.31-1.65.75L6.8 14.4H3.5A1.5 1.5 0 0 1 2 12.9v-1.8a1.5 1.5 0 0 1 1.5-1.5Z"
          />
          <path
            d="M15.8 8.8a4.5 4.5 0 0 1 0 6.4M18.6 6.2a8.2 8.2 0 0 1 0 11.6"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
        </svg>
      );

    case 'volume-low':
      // Speaker cone for minimum end of volume bar
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden={!title}>
          {title && <title>{title}</title>}
          <path d="M5.5 9.6h3.3l4.2-3.7c.64-.56 1.65-.1 1.65.75v10.7c0 .85-1.01 1.31-1.65.75l-4.2-3.7H5.5A1.5 1.5 0 0 1 4 12.9v-1.8a1.5 1.5 0 0 1 1.5-1.5Z" />
        </svg>
      );

    case 'mute':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden={!title}>
          {title && <title>{title}</title>}
          <path
            fill="currentColor"
            d="M3.5 9.6h3.3l4.2-3.7c.64-.56 1.65-.1 1.65.75v10.7c0 .85-1.01 1.31-1.65.75L6.8 14.4H3.5A1.5 1.5 0 0 1 2 12.9v-1.8a1.5 1.5 0 0 1 1.5-1.5Z"
          />
          <path
            d="m16.2 9.5 5 5m0-5-5 5"
            stroke="currentColor"
            strokeWidth={strokeWidth}
            strokeLinecap="round"
          />
        </svg>
      );

    case 'more':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden={!title}>
          {title && <title>{title}</title>}
          <circle cx="5.8" cy="12" r="1.75" />
          <circle cx="12" cy="12" r="1.75" />
          <circle cx="18.2" cy="12" r="1.75" />
        </svg>
      );

    case 'crossfade':
      // Smooth crossing fade curves (Screenshot 3 row 2)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth + 0.2}
          strokeLinecap="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="M3 7c5.2 0 7.8 10 18 10" />
          <path d="M3 17c5.2 0 7.8-10 18-10" />
        </svg>
      );

    case 'automix':
      // Interlocking twin vinyl discs (Screenshot 3 row 1)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <circle cx="8.8" cy="12" r="5.3" />
          <circle cx="15.2" cy="12" r="5.3" fill="currentColor" fillOpacity="0.22" />
          <circle cx="15.2" cy="12" r="1.6" fill="currentColor" stroke="none" />
        </svg>
      );

    case 'lossless':
      // Triple intertwined sine wave symbol (Screenshot 2 row 1 & Screenshot 3 row 8)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={1.65}
          strokeLinecap="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="M2.2 14.5c1.5-5.5 3.6-8.2 5.4-8.2 2.4 0 4.2 11.4 6.6 11.4 1.8 0 3.7-2.7 5.2-8.2" />
          <path d="M4.4 15.8c1.5-5.5 3.6-8.2 5.4-8.2 2.4 0 4.2 11.4 6.6 11.4 1.5 0 3.1-2.1 4.4-6.4" opacity="0.82" />
          <path d="M6.6 17c1.5-5.5 3.5-8.2 5.3-8.2 2.4 0 4.2 10.6 6.4 10.6 1.1 0 2.3-1.4 3.4-4.6" opacity="0.65" />
        </svg>
      );

    case 'dolby-atmos':
      // Opposing double-D symbol (Screenshot 3 row 7)
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden={!title}>
          {title && <title>{title}</title>}
          <path d="M3 5.5h3.2a6.5 6.5 0 0 1 0 13H3v-13Zm18 0h-3.2a6.5 6.5 0 0 0 0 13H21v-13Z" />
        </svg>
      );

    /* ========================================================================
     * LIBRARY & ACTIONS
     * ====================================================================== */
    case 'playlist':
      // Horizontal lines on left + musical note on right (Screenshot 1 row 1)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <line x1="3.5" y1="6.5" x2="12.5" y2="6.5" />
          <line x1="3.5" y1="11" x2="12.5" y2="11" />
          <line x1="3.5" y1="15.5" x2="9.5" y2="15.5" />
          <path d="M16 16.5V5.5l4.5-1v3l-4.5 1" />
          <circle cx="13.8" cy="16.8" r="2.3" fill="currentColor" stroke="none" />
        </svg>
      );

    case 'collaborative-playlist':
      // Two user silhouettes side-by-side (Screenshot 1 row 2)
      return (
        <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden={!title}>
          {title && <title>{title}</title>}
          <circle cx="8.5" cy="8.2" r="3" />
          <path d="M2.8 18.4c0-2.6 2.55-4.6 5.7-4.6s5.7 2 5.7 4.6v.8H2.8v-.8Z" />
          <circle cx="16.2" cy="9.2" r="2.4" opacity="0.85" />
          <path
            d="M13.5 14.3c.8-.32 1.72-.5 2.7-.5 2.65 0 4.8 1.68 4.8 3.85v.75h-5.6v-.75c0-1.36-.73-2.55-1.9-3.35Z"
            opacity="0.85"
          />
        </svg>
      );

    case 'add':
      // Clean rounded cross + (Screenshot 1 row 5)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth + 0.15}
          strokeLinecap="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <line x1="12" y1="4.8" x2="12" y2="19.2" />
          <line x1="4.8" y1="12" x2="19.2" y2="12" />
        </svg>
      );

    case 'add-box':
      // Rounded square with + inside (Screenshot 4 row 9)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <rect x="3.5" y="4.5" width="17" height="15" rx="3.8" />
          <line x1="12" y1="8.2" x2="12" y2="15.8" />
          <line x1="8.2" y1="12" x2="15.8" y2="12" />
        </svg>
      );

    case 'remove':
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="M4.5 6.8h15M9.5 6.8V5.2a1.4 1.4 0 0 1 1.4-1.4h2.2a1.4 1.4 0 0 1 1.4 1.4v1.6M6.8 6.8l.8 11.8a2 2 0 0 0 2 1.8h4.8a2 2 0 0 0 2-1.8l.8-11.8" />
        </svg>
      );

    case 'remove-box':
      // Rounded square with - inside (Screenshot 4 row 10)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <rect x="3.5" y="4.5" width="17" height="15" rx="3.8" />
          <line x1="8.2" y1="12" x2="15.8" y2="12" />
        </svg>
      );

    case 'download':
      // Clean downward arrow (Screenshot 1 row 6)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth + 0.1}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <line x1="12" y1="4.2" x2="12" y2="18.8" />
          <path d="m6.5 13.5 5.5 5.6 5.5-5.6" />
        </svg>
      );

    case 'downloaded':
      // Downward arrow inside a filled circle (Screenshot 1 row 7)
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden={!title}>
          {title && <title>{title}</title>}
          <path
            fill="currentColor"
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 2.2a9.8 9.8 0 1 0 0 19.6 9.8 9.8 0 0 0 0-19.6Zm.9 4.9a.9.9 0 1 0-1.8 0v6.68l-2.36-2.36a.9.9 0 0 0-1.28 1.28l3.9 3.9a.9.9 0 0 0 1.28 0l3.9-3.9a.9.9 0 1 0-1.28-1.28L12.9 13.78V7.1Z"
          />
        </svg>
      );

    case 'cloud-download':
      // Cloud with downward arrow (Screenshot 1 row 8)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="M7.8 17.5H6.4a4.2 4.2 0 0 1-.4-8.38A5.8 5.8 0 0 1 17.3 8.2a3.8 3.8 0 0 1 .5 7.57h-1.6" />
          <line x1="12" y1="11.2" x2="12" y2="20.2" />
          <path d="m9.2 17.4 2.8 2.8 2.8-2.8" />
        </svg>
      );

    case 'cloud-unavailable':
      // Cloud with diagonal slash (Screenshot 1 row 9)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="M6.4 17.5a4.2 4.2 0 0 1-.4-8.38A5.8 5.8 0 0 1 17.3 8.2a3.8 3.8 0 0 1 .5 7.57H6.4Z" />
          <line x1="4.5" y1="4.5" x2="19.5" y2="19.5" />
        </svg>
      );

    case 'unavailable':
      // Filled circle with exclamation mark (Screenshot 4 row 1)
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden={!title}>
          {title && <title>{title}</title>}
          <path
            fill="currentColor"
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 2.2a9.8 9.8 0 1 0 0 19.6 9.8 9.8 0 0 0 0-19.6Zm0 4.8a1.1 1.1 0 0 1 1.1 1.1v5.2a1.1 1.1 0 1 1-2.2 0V8.1A1.1 1.1 0 0 1 12 7Zm0 10.2a1.25 1.25 0 1 0 0-2.5 1.25 1.25 0 0 0 0 2.5Z"
          />
        </svg>
      );

    case 'sort-filter':
      // Three decreasing horizontal bars + right chevron (Screenshot 3 row 3)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <line x1="2.5" y1="7" x2="14.5" y2="7" />
          <line x1="4.5" y1="12" x2="12.5" y2="12" />
          <line x1="6.5" y1="17" x2="10.5" y2="17" />
          <path d="m16.5 10.5 2.5 2.5 2.5-2.5" />
        </svg>
      );

    case 'explicit':
      // Filled rounded square with cutout E (Screenshot 5 row 7)
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden={!title}>
          {title && <title>{title}</title>}
          <path
            fill="currentColor"
            fillRule="evenodd"
            clipRule="evenodd"
            d="M6.2 3.2h11.6a3 3 0 0 1 3 3v11.6a3 3 0 0 1-3 3H6.2a3 3 0 0 1-3-3V6.2a3 3 0 0 1 3-3Zm2.6 4.5v8.6h6.4v-1.8h-4.4v-1.7h3.8v-1.7h-3.8V9.5h4.4V7.7H8.8Z"
          />
        </svg>
      );

    case 'history':
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="M3.6 12a8.4 8.4 0 1 0 2.3-5.8L3.6 8.5" />
          <path d="M3.6 4.2v4.3h4.3" />
          <path d="M12 7.5v4.8l3.2 1.9" />
        </svg>
      );

    case 'share':
      // Apple Music upward arrow from rounded box
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="M12 3.2v11.5" />
          <path d="m8.2 6.8 3.8-3.8 3.8 3.8" />
          <path d="M7.5 10.2H6.2a2.2 2.2 0 0 0-2.2 2.2v6.2a2.2 2.2 0 0 0 2.2 2.2h11.6a2.2 2.2 0 0 0 2.2-2.2v-6.2a2.2 2.2 0 0 0-2.2-2.2h-1.3" />
        </svg>
      );

    case 'camera':
      // Rounded camera icon (Screenshot 5 row 8)
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden={!title}>
          {title && <title>{title}</title>}
          {filled ? (
            <path
              fill="currentColor"
              fillRule="evenodd"
              clipRule="evenodd"
              d="M9.2 4.5a1.6 1.6 0 0 0-1.35.75L6.8 6.8H4.6A2.6 2.6 0 0 0 2 9.4v8.4a2.6 2.6 0 0 0 2.6 2.6h14.8a2.6 2.6 0 0 0 2.6-2.6V9.4a2.6 2.6 0 0 0-2.6-2.6h-2.2l-1.05-1.55a1.6 1.6 0 0 0-1.35-.75H9.2Zm2.8 12.2a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"
            />
          ) : (
            <>
              <path
                stroke="currentColor"
                strokeWidth={strokeWidth}
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M9.2 4.8h5.6l1.4 2.2h3.2A2.4 2.4 0 0 1 21.8 9.4v8.2a2.4 2.4 0 0 1-2.4 2.4H4.6a2.4 2.4 0 0 1-2.4-2.4V9.4A2.4 2.4 0 0 1 4.6 7h3.2l1.4-2.2Z"
              />
              <circle cx="12" cy="13.2" r="3.3" stroke="currentColor" strokeWidth={strokeWidth} />
            </>
          )}
        </svg>
      );

    case 'check':
      // Rounded checkmark (Screenshot 4 row 3)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth + 0.25}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="m4.8 12.6 4.8 5 9.6-11.2" />
        </svg>
      );

    case 'check-circle':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden={!title}>
          {title && <title>{title}</title>}
          <path
            fill="currentColor"
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12 2.2a9.8 9.8 0 1 0 0 19.6 9.8 9.8 0 0 0 0-19.6Zm4.56 7.54a.95.95 0 0 0-1.37-1.32l-4.43 4.6-2.18-2.18a.95.95 0 1 0-1.34 1.34l2.87 2.87a.95.95 0 0 0 1.36-.02l5.09-5.29Z"
          />
        </svg>
      );

    /* ========================================================================
     * NAVIGATION & SETTINGS
     * ====================================================================== */
    case 'home':
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill={filled ? 'currentColor' : 'none'}
          stroke="currentColor"
          strokeWidth={filled ? 0 : strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="M3.5 10.6 12 3.5l8.5 7.1V19a1.8 1.8 0 0 1-1.8 1.8h-4.1v-5.2a1.2 1.2 0 0 0-1.2-1.2h-2.8a1.2 1.2 0 0 0-1.2 1.2v5.2H5.3A1.8 1.8 0 0 1 3.5 19v-8.4Z" />
        </svg>
      );

    case 'explore':
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill={filled ? 'currentColor' : 'none'}
          stroke="currentColor"
          strokeWidth={ strokeWidth }
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <rect x="3.5" y="3.5" width="7.2" height="7.2" rx="2" />
          <rect x="13.3" y="3.5" width="7.2" height="7.2" rx="2" />
          <rect x="3.5" y="13.3" width="7.2" height="7.2" rx="2" />
          <rect x="13.3" y="13.3" width="7.2" height="7.2" rx="2" />
        </svg>
      );

    case 'radio':
      // Apple Music broadcast waves ((•)) (Screenshot 4 row 2)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <circle cx="12" cy="12" r="1.9" fill="currentColor" stroke="none" />
          <path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7" />
          <path d="M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8" />
        </svg>
      );

    case 'library':
      return (
        <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden={!title}>
          {title && <title>{title}</title>}
          <rect
            x="7"
            y="3.2"
            width="10"
            height="1.8"
            rx="0.9"
            fill="currentColor"
            opacity={filled ? 0.95 : 0.72}
          />
          <rect
            x="5.2"
            y="6.3"
            width="13.6"
            height="1.9"
            rx="0.95"
            fill="currentColor"
            opacity={filled ? 0.98 : 0.85}
          />
          <rect x="3.5" y="9.6" width="17" height="11.4" rx="2.6" fill="currentColor" />
        </svg>
      );

    case 'search':
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth + 0.15}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <circle cx="10.8" cy="10.8" r="6.8" />
          <line x1="15.8" y1="15.8" x2="20.4" y2="20.4" />
        </svg>
      );

    case 'settings':
      // Apple Music gear symbol (Screenshot 4 row 8)
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <circle cx="12" cy="12" r="3.2" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1Z" />
        </svg>
      );

    case 'account':
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill={filled ? 'currentColor' : 'none'}
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <circle cx="12" cy="8" r="3.8" />
          <path d="M4.8 19.6c1.5-3.3 4.2-5 7.2-5s5.7 1.7 7.2 5" />
        </svg>
      );

    case 'back':
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth + 0.25}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="m14.8 5.5-6.5 6.5 6.5 6.5" />
        </svg>
      );

    case 'forward':
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth + 0.25}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="m9.2 5.5 6.5 6.5-6.5 6.5" />
        </svg>
      );

    case 'down':
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth + 0.25}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="m5.5 9.2 6.5 6.5 6.5-6.5" />
        </svg>
      );

    case 'close':
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth + 0.2}
          strokeLinecap="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="M6 6l12 12M18 6 6 18" />
        </svg>
      );

    case 'wifi':
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="M2.5 8.8a15 15 0 0 1 19 0" />
          <path d="M5.8 12.4a10.2 10.2 0 0 1 12.4 0" />
          <path d="M9.1 16a5.2 5.2 0 0 1 5.8 0" />
          <circle cx="12" cy="19.2" r="1.2" fill="currentColor" stroke="none" />
        </svg>
      );

    case 'mobile-data':
      // Cellular / live stream broadcast waves ((•))
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <circle cx="12" cy="12" r="1.8" fill="currentColor" stroke="none" />
          <path d="M8.5 8.5a5 5 0 0 0 0 7M15.5 8.5a5 5 0 0 1 0 7" />
          <path d="M5.6 5.6a9 9 0 0 0 0 12.8M18.4 5.6a9 9 0 0 1 0 12.8" />
        </svg>
      );

    case 'audio-sources':
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <path d="m12 3.2 8.8 4.4L12 12 3.2 7.6 12 3.2Z" />
          <path d="m3.2 12.2 8.8 4.4 8.8-4.4" />
          <path d="m3.2 16.8 8.8 4.4 8.8-4.4" />
        </svg>
      );

    case 'storage':
      return (
        <svg
          viewBox="0 0 24 24"
          className={className}
          fill="none"
          stroke="currentColor"
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden={!title}
        >
          {title && <title>{title}</title>}
          <rect x="3.2" y="5" width="17.6" height="14" rx="3" />
          <line x1="3.2" y1="13.5" x2="20.8" y2="13.5" />
          <circle cx="7" cy="16.3" r="1" fill="currentColor" stroke="none" />
          <circle cx="10.2" cy="16.3" r="1" fill="currentColor" stroke="none" />
        </svg>
      );
  }
};
