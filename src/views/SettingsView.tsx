import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  ChevronRight,
  CircleArrowDown,
  CircleEllipsis,
  CirclePlay,
  Gauge,
  Globe,
  Paintbrush,
  Puzzle,
  Search,
  User,
  Users,
  Video,
  Watch,
  Wifi,
  X,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { AppIcon } from '../components/AppIcon';
import { SettingsAccountIntegrations } from '../components/SettingsAccountIntegrations';
import { SettingsAudioSources } from '../components/SettingsAudioSources';
import { SettingsFooter } from '../components/settings/SettingsFooter';
import { SettingsListenTogether } from '../components/settings/SettingsListenTogether';
import {
  SettingsPageShell,
  SettingsSectionTitle,
  SettingsSwitch,
} from '../components/settings/SettingsPrimitives';
import {
  AppearanceSubpage,
  AudioQualitySubpage,
  AutomixPerformanceSubpage,
  BackupRestoreSubpage,
  BitPerfectOutputSubpage,
  ContentPreferencesSubpage,
  DownloadsSubpage,
  DownloadQualitySubpage,
  EqualizerPresetSubpage,
  EqualizerSubpage,
  LanguageSubpage,
  LocalMusicSubpage,
  MiscSubpage,
  MobileQualitySubpage,
  PerformanceSubpage,
  PlaybackSubpage,
  StorageSubpage,
  WearOsSubpage,
  WifiQualitySubpage,
} from '../components/settings/SettingsSubpages';
import type { SettingsSubView } from '../types/music';

function snapWindowScroll(top: number) {
  try {
    window.scrollTo({ top, behavior: 'instant' as ScrollBehavior });
  } catch {
    window.scrollTo(0, top);
  }
}

/* Custom crisp monochrome SVG icons matching Settings reference */
const MobileSignalBarsIcon: React.FC<{ className?: string }> = ({ className = 'w-[21px] h-[21px]' }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden="true">
    <rect x="3.4" y="15.2" width="3" height="5.3" rx="1.1" />
    <rect x="8.1" y="11.8" width="3" height="8.7" rx="1.1" />
    <rect x="12.8" y="8.4" width="3" height="12.1" rx="1.1" />
    <rect x="17.5" y="4.8" width="3" height="15.7" rx="1.1" />
  </svg>
);

const LocalMusicHouseIcon: React.FC<{ className?: string }> = ({ className = 'w-[22px] h-[22px]' }) => (
  <svg
    viewBox="0 0 24 24"
    className={className}
    fill="none"
    stroke="currentColor"
    strokeWidth={1.85}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M3.5 10.7 12 3.8l8.5 6.9V19a1.8 1.8 0 0 1-1.8 1.8H5.3A1.8 1.8 0 0 1 3.5 19v-8.3Z" />
    <path d="M12.7 15.6V10l2.8.8" />
    <circle cx="10.9" cy="15.8" r="1.75" fill="currentColor" stroke="none" />
  </svg>
);

const StorageDriveIcon: React.FC<{ className?: string }> = ({ className = 'w-[22px] h-[22px]' }) => (
  <svg
    viewBox="0 0 24 24"
    className={className}
    fill="none"
    stroke="currentColor"
    strokeWidth={1.85}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M6.2 5.4A2.2 2.2 0 0 1 8.3 4h7.4a2.2 2.2 0 0 1 2.1 1.4l2.3 6.8c.2.5.3 1.1.3 1.6v3.4a2.4 2.4 0 0 1-2.4 2.4H6a2.4 2.4 0 0 1-2.4-2.4v-3.4c0-.5.1-1.1.3-1.6l2.3-6.8Z" />
    <path d="M3.8 14.2h16.4" />
    <line x1="7.5" y1="16.9" x2="7.5" y2="17.1" strokeWidth={2.2} />
    <line x1="10.5" y1="16.9" x2="10.5" y2="17.1" strokeWidth={2.2} />
    <line x1="13.5" y1="16.9" x2="13.5" y2="17.1" strokeWidth={2.2} />
    <line x1="16.5" y1="16.9" x2="16.5" y2="17.1" strokeWidth={2.2} />
  </svg>
);

interface GroupedCardProps {
  children: React.ReactNode;
}

const SettingsCard: React.FC<GroupedCardProps> = ({ children }) => (
  <div className="rounded-[22px] wc-glass-group overflow-hidden">
    {children}
  </div>
);

interface InsetDividerProps {
  hasLeadingSlot: boolean;
}

const InsetDivider: React.FC<InsetDividerProps> = ({ hasLeadingSlot }) => (
  <div
    aria-hidden="true"
    className={`h-[1px] bg-black/[0.055] dark:bg-white/[0.06] ${
      hasLeadingSlot ? 'ml-[58px]' : 'ml-4'
    }`}
  />
);

interface MainSettingsRowProps {
  leading?: React.ReactNode;
  title: string;
  subtitle?: string;
  badge?: string;
  value?: string;
  rightSlot?: React.ReactNode;
  showChevron?: boolean;
  onClick?: () => void;
  disabled?: boolean;
  isLast?: boolean;
}

const MainSettingsRow: React.FC<MainSettingsRowProps> = ({
  leading,
  title,
  subtitle,
  badge,
  value,
  rightSlot,
  showChevron = false,
  onClick,
  disabled = false,
  isLast = false,
}) => {
  const interactive = Boolean(onClick) && !disabled;
  const Wrapper: 'button' | 'div' = interactive ? 'button' : 'div';
  const hasLeading = leading !== undefined && leading !== null;

  return (
    <>
      <Wrapper
        {...(interactive ? { type: 'button' as const, onClick } : {})}
        className={`w-full min-h-[54px] flex items-center gap-3.5 px-4 py-3.5 text-left transition-colors ${
          interactive
            ? 'hover:bg-black/[0.035] active:bg-black/[0.06] dark:hover:bg-white/[0.035] dark:active:bg-white/[0.06]'
            : ''
        }`}
      >
        {hasLeading && (
          <span
            className={`w-7 flex items-center justify-center shrink-0 ${
              disabled
                ? 'text-zinc-400 dark:text-zinc-500'
                : 'text-zinc-950 dark:text-zinc-100'
            }`}
          >
            {leading}
          </span>
        )}

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <p
              className={`text-[15.5px] font-medium leading-[1.3] tracking-[-0.005em] truncate ${
                disabled
                  ? 'text-zinc-400 dark:text-zinc-500'
                  : 'text-zinc-950 dark:text-zinc-100'
              }`}
            >
              {title}
            </p>
            {badge && (
              <span className="shrink-0 rounded-full bg-black/[0.075] dark:bg-white/[0.11] px-2 py-[2px] text-[10px] font-bold uppercase tracking-[0.04em] text-zinc-700 dark:text-zinc-200">
                {badge}
              </span>
            )}
          </div>
          {subtitle && (
            <p
              className={`mt-0.5 text-[13px] leading-[1.35] ${
                disabled
                  ? 'text-zinc-400 dark:text-zinc-500'
                  : 'text-zinc-500 dark:text-zinc-400'
              }`}
            >
              {subtitle}
            </p>
          )}
        </div>

        {value && (
          <span className="text-[14.5px] text-zinc-500 dark:text-zinc-400 shrink-0 max-w-[140px] truncate">
            {value}
          </span>
        )}

        {rightSlot}

        {showChevron && (
          <ChevronRight className="w-[18px] h-[18px] text-zinc-400 dark:text-zinc-500 shrink-0 -mr-0.5" />
        )}
      </Wrapper>

      {!isLast && <InsetDivider hasLeadingSlot={hasLeading} />}
    </>
  );
};

interface SearchEntry {
  id: string;
  target?: SettingsSubView;
  leading?: React.ReactNode;
  title: string;
  subtitle?: string;
  badge?: string;
  value?: string;
  keywords: string;
  kind: 'route' | 'directToggle' | 'atmosToggle';
}

type NavigatorWithConnection = Navigator & {
  connection?: {
    type?: string;
    addEventListener?: (event: string, listener: () => void) => void;
    removeEventListener?: (event: string, listener: () => void) => void;
  };
};

export const SettingsView: React.FC = () => {
  const {
    user,
    setActiveSection,
    settingsSubView,
    setSettingsSubView,
    preferences,
    updatePreferences,
    ytMusicStatus,
    spotifyStatus,
    listenTogetherSession,
    listenTogetherParticipants,
  } = useWaveChord();

  const [query, setQuery] = useState('');
  const [atmosSupported, setAtmosSupported] = useState(false);
  const [isCellularActive, setIsCellularActive] = useState(false);

  const savedMainScrollRef = useRef(0);
  const prevSubViewRef = useRef<SettingsSubView>(settingsSubView);

  // Real browser capability detection for Dolby Atmos (EC-3 / AC-3)
  useEffect(() => {
    let active = true;
    const detectAtmos = async () => {
      let supported = false;
      try {
        if (typeof navigator !== 'undefined' && 'mediaCapabilities' in navigator && navigator.mediaCapabilities?.decodingInfo) {
          const ec3 = await navigator.mediaCapabilities.decodingInfo({
            type: 'file',
            audio: { contentType: 'audio/mp4; codecs="ec-3"' },
          });
          if (ec3?.supported) supported = true;
        } else if (typeof document !== 'undefined') {
          const audioEl = document.createElement('audio');
          const res = audioEl.canPlayType('audio/mp4; codecs="ec-3"');
          if (res === 'probably') supported = true;
        }
      } catch {
        supported = false;
      }
      if (active) setAtmosSupported(supported);
    };
    void detectAtmos();
    return () => {
      active = false;
    };
  }, []);

  // Real network connection type detection for "IN USE" indicator on mobile data
  useEffect(() => {
    const nav = typeof navigator !== 'undefined' ? (navigator as NavigatorWithConnection) : undefined;
    const conn = nav?.connection;
    if (!conn) {
      setIsCellularActive(false);
      return;
    }
    const readType = () => {
      setIsCellularActive(conn.type === 'cellular');
    };
    readType();
    conn.addEventListener?.('change', readType);
    return () => {
      conn.removeEventListener?.('change', readType);
    };
  }, []);

  // Preserve main Settings scroll position when visiting & returning from subpages
  useEffect(() => {
    const prev = prevSubViewRef.current;
    if (settingsSubView !== 'main') {
      snapWindowScroll(0);
    } else if (prev !== 'main') {
      const targetTop = savedMainScrollRef.current;
      requestAnimationFrame(() => {
        snapWindowScroll(targetTop);
      });
    }
    prevSubViewRef.current = settingsSubView;
  }, [settingsSubView]);

  const openSubView = useCallback(
    (next: SettingsSubView) => {
      if (settingsSubView === 'main') {
        savedMainScrollRef.current =
          window.scrollY ||
          window.pageYOffset ||
          document.documentElement?.scrollTop ||
          0;
      }
      setSettingsSubView(next);
    },
    [settingsSubView, setSettingsSubView]
  );

  const goBackToMain = useCallback(() => {
    setSettingsSubView('main');
  }, [setSettingsSubView]);

  const handleEscapeBack = useCallback(() => {
    switch (settingsSubView) {
      case 'equalizerPreset':
        setSettingsSubView('equalizer');
        break;
      case 'bitPerfectOutput':
      case 'automixPerformance':
      case 'equalizer':
        setSettingsSubView('playback');
        break;
      case 'downloadQuality':
        setSettingsSubView('downloads');
        break;
      default:
        setSettingsSubView('main');
        break;
    }
  }, [setSettingsSubView, settingsSubView]);

  useEffect(() => {
    if (settingsSubView === 'main') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (document.querySelector('[aria-modal="true"]')) return;
        handleEscapeBack();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [settingsSubView, handleEscapeBack]);

  // Real user/connected profile avatar & handle
  const profileAvatarUrl =
    ytMusicStatus?.activeProfile?.avatarUrl ||
    user?.photoURL ||
    spotifyStatus?.profile?.avatarUrl ||
    undefined;

  const accountSubtitle = useMemo(() => {
    if (ytMusicStatus?.activeProfile?.handle) {
      return ytMusicStatus.activeProfile.handle;
    }
    if (ytMusicStatus?.activeProfile?.name) {
      return ytMusicStatus.activeProfile.name;
    }
    if (user?.displayName) {
      return user.displayName;
    }
    if (user?.email) {
      return user.email;
    }
    if (spotifyStatus?.profile?.displayName) {
      return spotifyStatus.profile.displayName;
    }
    return 'Not signed in';
  }, [
    ytMusicStatus?.activeProfile?.handle,
    ytMusicStatus?.activeProfile?.name,
    user?.displayName,
    user?.email,
    spotifyStatus?.profile?.displayName,
  ]);

  const wifiQualityValue = preferences.wifiAudioQuality || 'Lossless';
  const mobileQualityValue = preferences.mobileAudioQuality || 'High';
  const directSourceEnabled = preferences.directSourceStream !== false;

  const generalItems = useMemo(
    () => [
      {
        id: 'downloads' as SettingsSubView,
        title: 'Downloads',
        leading: <CircleArrowDown className="w-[21px] h-[21px]" strokeWidth={1.85} />,
        keywords: 'downloads offline tracks vault saved files',
      },
      {
        id: 'playback' as SettingsSubView,
        title: 'Playback',
        leading: <CirclePlay className="w-[21px] h-[21px]" strokeWidth={1.85} />,
        keywords:
          'playback output precision 16-bit pcm 32-bit float usb dac bit-perfect loudness normalization automix skip silence fade out spatial audio crossfade gapless autoplay speed sleep timer equalizer',
      },
      {
        id: 'contentPreferences' as SettingsSubView,
        title: 'Content Preferences',
        leading: <Video className="w-[21px] h-[21px]" strokeWidth={1.85} />,
        keywords: 'content preferences explicit filter music languages region',
      },
      {
        id: 'appearance' as SettingsSubView,
        title: 'Appearance',
        leading: <Paintbrush className="w-[21px] h-[21px]" strokeWidth={1.85} />,
        keywords:
          'appearance theme light dark amoled system accent color liquid glass soft balanced rich intensity blur refraction dynamic colors',
      },
      {
        id: 'performance' as SettingsSubView,
        title: 'Performance',
        leading: <Gauge className="w-[21px] h-[21px]" strokeWidth={1.85} />,
        keywords: 'performance reduce motion animations blur load discovery cache',
      },
      {
        id: 'localMusic' as SettingsSubView,
        title: 'Local Music',
        leading: <LocalMusicHouseIcon className="w-[21px] h-[21px]" />,
        keywords: 'local music mp3 flac wav import device audio files',
      },
      {
        id: 'storage' as SettingsSubView,
        title: 'Storage',
        leading: <StorageDriveIcon className="w-[21px] h-[21px]" />,
        keywords: 'storage usage quota clear history recent searches cache',
      },
      {
        id: 'backupRestore' as SettingsSubView,
        title: 'Backup and Restore',
        leading: <Archive className="w-[21px] h-[21px]" strokeWidth={1.85} />,
        keywords: 'backup restore export import json playlists favorites settings',
      },
      {
        id: 'misc' as SettingsSubView,
        title: 'Miscellaneous',
        leading: <CircleEllipsis className="w-[21px] h-[21px]" strokeWidth={1.85} />,
        keywords: 'miscellaneous about version shortcuts acknowledgements',
      },
      {
        id: 'language' as SettingsSubView,
        title: 'Language',
        leading: <Globe className="w-[21px] h-[21px]" strokeWidth={1.85} />,
        keywords: 'language interface catalog romanized lyrics',
      },
    ],
    []
  );

  const searchableEntries = useMemo<SearchEntry[]>(() => {
    const accountIcon = profileAvatarUrl ? (
      <img
        src={profileAvatarUrl}
        alt={accountSubtitle}
        referrerPolicy="no-referrer"
        className="w-8 h-8 rounded-full object-cover bg-zinc-200 dark:bg-zinc-800"
      />
    ) : (
      <span className="w-8 h-8 rounded-full bg-zinc-950 dark:bg-zinc-800 flex items-center justify-center text-white">
        <User className="w-4 h-4" strokeWidth={2} />
      </span>
    );

    const listenSubtitle = listenTogetherSession
      ? `Active · ${listenTogetherSession.sessionCode} (${listenTogetherParticipants.length})`
      : 'Share a code and play the same music, in time';

    return [
      {
        id: 'accountIntegrations',
        target: 'accountIntegrations',
        leading: accountIcon,
        title: 'Account & integrations',
        subtitle: accountSubtitle,
        keywords:
          'account integrations sign in youtube music premium audio spotify discord rich presence listenbrainz last.fm scrobbling profile brand',
        kind: 'route',
      },
      {
        id: 'listenTogether',
        target: 'listenTogether',
        leading: <Users className="w-[21px] h-[21px]" strokeWidth={1.85} />,
        title: 'Listen together',
        subtitle: listenSubtitle,
        keywords: 'listen together share code session sync host guest friends',
        kind: 'route',
      },
      {
        id: 'audioSources',
        target: 'audioSources',
        leading: <Puzzle className="w-[21px] h-[21px]" strokeWidth={1.85} />,
        title: 'Sources',
        subtitle: 'Where audio comes from and the order used',
        keywords: 'sources audio priority fallback order addon webdav subsonic jellyfin saavn youtube',
        kind: 'route',
      },
      {
        id: 'directSourceStream',
        title: 'Direct Source Stream',
        keywords: 'direct source stream audio quality routing bypass',
        kind: 'directToggle',
      },
      {
        id: 'wifiQuality',
        target: 'wifiQuality',
        leading: <Wifi className="w-[21px] h-[21px]" strokeWidth={1.9} />,
        title: 'On Wi-Fi',
        value: wifiQualityValue,
        keywords: 'wifi wi-fi audio quality lossless high standard streaming',
        kind: 'route',
      },
      {
        id: 'mobileQuality',
        target: 'mobileQuality',
        leading: <MobileSignalBarsIcon className="w-[21px] h-[21px]" />,
        title: 'On mobile data',
        badge: isCellularActive ? 'IN USE' : undefined,
        value: mobileQualityValue,
        keywords: 'mobile data cellular audio quality lossless high standard streaming',
        kind: 'route',
      },
      {
        id: 'dolbyAtmos',
        leading: <AppIcon name="dolby-atmos" className="w-[21px] h-[21px]" />,
        title: 'Dolby Atmos',
        subtitle: atmosSupported
          ? 'Play spatial Atmos tracks when available'
          : "This device can't play Atmos, so these songs play in their usual version",
        keywords: 'dolby atmos spatial audio ec3 ac3 surround',
        kind: 'atmosToggle',
      },
      ...generalItems.map((item) => ({
        id: item.id,
        target: item.id,
        leading: item.leading,
        title: item.title,
        keywords: item.keywords,
        kind: 'route' as const,
      })),
      {
        id: 'equalizer',
        target: 'equalizer',
        leading: <CirclePlay className="w-[21px] h-[21px]" strokeWidth={1.85} />,
        title: 'Equalizer',
        subtitle: 'Tone, seven bands and balance',
        keywords: 'equalizer dynamic manual 2d tone pad warmth midrange broad focused 7 band preset balance system equalizer',
        kind: 'route' as const,
      },
      {
        id: 'bitPerfectOutput',
        target: 'bitPerfectOutput',
        leading: <CirclePlay className="w-[21px] h-[21px]" strokeWidth={1.85} />,
        title: 'Bit-perfect output',
        subtitle: 'USB DAC direct driver & AAudio exclusive output',
        keywords: 'bit-perfect usb dac direct driver aaudio exclusive android 14 audiooutput',
        kind: 'route' as const,
      },
      {
        id: 'automixPerformance',
        target: 'automixPerformance',
        leading: <CirclePlay className="w-[21px] h-[21px]" strokeWidth={1.85} />,
        title: 'Automix performance',
        subtitle: 'Analysis worker threads (Efficient, Balanced, Performance)',
        keywords: 'automix model threads efficient balanced performance beat transition',
        kind: 'route' as const,
      },
      {
        id: 'wearOs',
        target: 'wearOs',
        leading: <Watch className="w-[21px] h-[21px]" strokeWidth={1.85} />,
        title: 'WaveChord for Wear OS',
        value: 'Not supported on web',
        keywords: 'wavechord wear os smartwatch watch companion',
        kind: 'route',
      },
    ];
  }, [
    accountSubtitle,
    atmosSupported,
    generalItems,
    isCellularActive,
    listenTogetherParticipants.length,
    listenTogetherSession,
    mobileQualityValue,
    profileAvatarUrl,
    wifiQualityValue,
  ]);

  // Render active nested subpage
  switch (settingsSubView) {
    case 'accountIntegrations':
      return <SettingsAccountIntegrations onBack={goBackToMain} />;
    case 'listenTogether':
      return <SettingsListenTogether onBack={goBackToMain} />;
    case 'audioSources':
      return <SettingsAudioSources onBack={goBackToMain} />;
    case 'audioQuality':
      return <AudioQualitySubpage onBack={goBackToMain} />;
    case 'wifiQuality':
      return <WifiQualitySubpage onBack={goBackToMain} />;
    case 'mobileQuality':
      return <MobileQualitySubpage onBack={goBackToMain} />;
    case 'downloads':
      return <DownloadsSubpage onBack={goBackToMain} />;
    case 'downloadQuality':
      return <DownloadQualitySubpage onBack={() => setSettingsSubView('downloads')} />;
    case 'playback':
      return <PlaybackSubpage onBack={goBackToMain} />;
    case 'bitPerfectOutput':
      return <BitPerfectOutputSubpage onBack={() => setSettingsSubView('playback')} />;
    case 'automixPerformance':
      return <AutomixPerformanceSubpage onBack={() => setSettingsSubView('playback')} />;
    case 'equalizer':
      return <EqualizerSubpage onBack={() => setSettingsSubView('playback')} />;
    case 'equalizerPreset':
      return <EqualizerPresetSubpage onBack={() => setSettingsSubView('equalizer')} />;
    case 'contentPreferences':
      return <ContentPreferencesSubpage onBack={goBackToMain} />;
    case 'appearance':
      return <AppearanceSubpage onBack={goBackToMain} />;
    case 'performance':
      return <PerformanceSubpage onBack={goBackToMain} />;
    case 'localMusic':
      return <LocalMusicSubpage onBack={goBackToMain} />;
    case 'storage':
      return <StorageSubpage onBack={goBackToMain} />;
    case 'backupRestore':
      return <BackupRestoreSubpage onBack={goBackToMain} />;
    case 'language':
      return <LanguageSubpage onBack={goBackToMain} />;
    case 'misc':
      return <MiscSubpage onBack={goBackToMain} />;
    case 'wearOs':
      return <WearOsSubpage onBack={goBackToMain} />;
    case 'main':
    default:
      break;
  }

  const trimmedQuery = query.trim().toLowerCase();
  const filteredEntries = trimmedQuery
    ? searchableEntries.filter(
        (entry) =>
          entry.title.toLowerCase().includes(trimmedQuery) ||
          (entry.subtitle && entry.subtitle.toLowerCase().includes(trimmedQuery)) ||
          entry.keywords.toLowerCase().includes(trimmedQuery)
      )
    : null;

  const accountAvatar = profileAvatarUrl ? (
    <img
      src={profileAvatarUrl}
      alt={accountSubtitle}
      referrerPolicy="no-referrer"
      className="w-8 h-8 rounded-full object-cover bg-zinc-200 dark:bg-zinc-800"
    />
  ) : (
    <span className="w-8 h-8 rounded-full bg-zinc-950 dark:bg-zinc-800 flex items-center justify-center text-white">
      <User className="w-4 h-4" strokeWidth={2} />
    </span>
  );

  const listenTogetherSubtitle = listenTogetherSession
    ? `Active · ${listenTogetherSession.sessionCode} (${listenTogetherParticipants.length})`
    : 'Share a code and play the same music, in time';

  return (
    <SettingsPageShell
      title="Settings"
      titleClassName="text-[34px] font-extrabold tracking-[-0.025em] text-zinc-950 dark:text-white leading-[1.12]"
      childrenSpacingClassName="space-y-6"
      onBack={() => setActiveSection('home')}
    >
      {/* Rounded Liquid Glass Search Field */}
      <div className="relative">
        <Search className="w-[18px] h-[18px] text-zinc-500 dark:text-zinc-400 absolute left-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search settings"
          aria-label="Search settings"
          className="w-full rounded-2xl wc-glass-input pl-11 pr-10 py-3 text-[15px] text-zinc-950 dark:text-white placeholder:text-zinc-500 dark:placeholder:text-zinc-400 focus:outline-none"
        />
        {query && (
          <button
            type="button"
            onClick={() => setQuery('')}
            aria-label="Clear search"
            className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1.5 rounded-full text-zinc-500 hover:text-zinc-950 hover:bg-black/[0.05] dark:text-zinc-400 dark:hover:text-white dark:hover:bg-white/[0.08] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>

      {filteredEntries ? (
        <SettingsCard>
          {filteredEntries.length === 0 ? (
            <MainSettingsRow
              leading={<Search className="w-[20px] h-[20px] text-zinc-400 dark:text-zinc-500" />}
              title={`No settings matching "${query}"`}
              isLast
            />
          ) : (
            filteredEntries.map((entry, idx) => {
              const isLast = idx === filteredEntries.length - 1;
              if (entry.kind === 'directToggle') {
                return (
                  <MainSettingsRow
                    key={entry.id}
                    title={entry.title}
                    rightSlot={
                      <SettingsSwitch
                        checked={directSourceEnabled}
                        onChange={(val) => updatePreferences({ directSourceStream: val })}
                        label="Direct Source Stream"
                      />
                    }
                    isLast={isLast}
                  />
                );
              }
              if (entry.kind === 'atmosToggle') {
                return (
                  <MainSettingsRow
                    key={entry.id}
                    leading={entry.leading}
                    title={entry.title}
                    subtitle={entry.subtitle}
                    disabled={!atmosSupported}
                    rightSlot={
                      <SettingsSwitch
                        checked={atmosSupported && Boolean(preferences.dolbyAtmosEnabled)}
                        onChange={(val) => updatePreferences({ dolbyAtmosEnabled: val })}
                        disabled={!atmosSupported}
                        label="Dolby Atmos"
                      />
                    }
                    isLast={isLast}
                  />
                );
              }
              return (
                <MainSettingsRow
                  key={entry.id}
                  leading={entry.leading}
                  title={entry.title}
                  subtitle={entry.subtitle}
                  badge={entry.badge}
                  value={entry.value}
                  onClick={entry.target ? () => openSubView(entry.target!) : undefined}
                  showChevron
                  isLast={isLast}
                />
              );
            })
          )}
        </SettingsCard>
      ) : (
        <>
          {/* Group 1 — Account */}
          <SettingsCard>
            <MainSettingsRow
              leading={accountAvatar}
              title="Account & integrations"
              subtitle={accountSubtitle}
              onClick={() => openSubView('accountIntegrations')}
              showChevron
            />
            <MainSettingsRow
              leading={<Users className="w-[21px] h-[21px]" strokeWidth={1.85} />}
              title="Listen together"
              subtitle={listenTogetherSubtitle}
              onClick={() => openSubView('listenTogether')}
              showChevron
              isLast
            />
          </SettingsCard>

          {/* Group 2 — AUDIO QUALITY */}
          <div>
            <SettingsSectionTitle>AUDIO QUALITY</SettingsSectionTitle>
            <SettingsCard>
              <MainSettingsRow
                leading={<Puzzle className="w-[21px] h-[21px]" strokeWidth={1.85} />}
                title="Sources"
                subtitle="Where audio comes from and the order used"
                onClick={() => openSubView('audioSources')}
                showChevron
              />
              <MainSettingsRow
                title="Direct Source Stream"
                rightSlot={
                  <SettingsSwitch
                    checked={directSourceEnabled}
                    onChange={(val) => updatePreferences({ directSourceStream: val })}
                    label="Direct Source Stream"
                  />
                }
              />
              <MainSettingsRow
                leading={<Wifi className="w-[21px] h-[21px]" strokeWidth={1.9} />}
                title="On Wi-Fi"
                value={wifiQualityValue}
                onClick={() => openSubView('wifiQuality')}
                showChevron
              />
              <MainSettingsRow
                leading={<MobileSignalBarsIcon className="w-[21px] h-[21px]" />}
                title="On mobile data"
                badge={isCellularActive ? 'IN USE' : undefined}
                value={mobileQualityValue}
                onClick={() => openSubView('mobileQuality')}
                showChevron
              />
              <MainSettingsRow
                leading={<AppIcon name="dolby-atmos" className="w-[21px] h-[21px]" />}
                title="Dolby Atmos"
                subtitle={
                  atmosSupported
                    ? 'Play spatial Atmos tracks when available'
                    : "This device can't play Atmos, so these songs play in their usual version"
                }
                disabled={!atmosSupported}
                rightSlot={
                  <SettingsSwitch
                    checked={atmosSupported && Boolean(preferences.dolbyAtmosEnabled)}
                    onChange={(val) => updatePreferences({ dolbyAtmosEnabled: val })}
                    disabled={!atmosSupported}
                    label="Dolby Atmos"
                  />
                }
                isLast
              />
            </SettingsCard>
          </div>

          {/* Group 3 — General Settings (10 rows in one continuous card) */}
          <SettingsCard>
            {generalItems.map((item, idx) => (
              <MainSettingsRow
                key={item.id}
                leading={item.leading}
                title={item.title}
                onClick={() => openSubView(item.id)}
                showChevron
                isLast={idx === generalItems.length - 1}
              />
            ))}
          </SettingsCard>

          {/* Group 4 — Wear OS */}
          <SettingsCard>
            <MainSettingsRow
              leading={<Watch className="w-[21px] h-[21px]" strokeWidth={1.85} />}
              title="WaveChord for Wear OS"
              value="Not supported on web"
              onClick={() => openSubView('wearOs')}
              showChevron
              isLast
            />
          </SettingsCard>

          <SettingsFooter />
        </>
      )}
    </SettingsPageShell>
  );
};
