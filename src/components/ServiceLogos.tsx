import React from 'react';

interface LogoProps {
  className?: string;
}

/**
 * Brand-accurate YouTube Music vector mark: crimson circle with clean white inner ring and play triangle.
 */
export const YouTubeMusicLogo: React.FC<LogoProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#FF0033" />
    <circle cx="12" cy="12" r="6.2" stroke="#FFFFFF" strokeWidth="1.25" />
    <path d="M10.1 8.85L15.6 12L10.1 15.15V8.85Z" fill="#FFFFFF" />
  </svg>
);

/**
 * Brand-accurate Spotify vector mark: Spotify green disc with three signature acoustic arcs.
 */
export const SpotifyLogo: React.FC<LogoProps> = ({ className = 'w-5 h-5' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="none" aria-hidden="true">
    <circle cx="12" cy="12" r="10.5" fill="#1ED760" />
    <path
      d="M7.15 9.85C10.35 8.85 14.35 9.05 17.25 10.65"
      stroke="#0A0A0C"
      strokeWidth="1.85"
      strokeLinecap="round"
    />
    <path
      d="M7.85 12.65C10.55 11.8 13.85 12.0 16.35 13.35"
      stroke="#0A0A0C"
      strokeWidth="1.6"
      strokeLinecap="round"
    />
    <path
      d="M8.55 15.25C10.75 14.6 13.35 14.75 15.35 15.85"
      stroke="#0A0A0C"
      strokeWidth="1.4"
      strokeLinecap="round"
    />
  </svg>
);
