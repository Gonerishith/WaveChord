// Unofficial API, personal learning use only. May break if YouTube changes.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  ChevronRight,
  CircleUserRound,
  Cloud,
  Copy,
  ExternalLink,
  History,
  Loader2,
  Sparkles,
  User,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { triggerHaptic } from '../lib/haptics';
import { getYtmStatus, startYtmDeviceLogin } from '../services/ytmClient';
import { AppIcon } from './AppIcon';
import {
  DiscordBrandIcon,
  SpotifyBrandIcon,
  YouTubeMusicBrandIcon,
} from './BrandIcons';
import { SettingsSectionTitle, SettingsSwitch } from './settings/SettingsPrimitives';
import { SpotifyIntegrationSubpage } from './settings/SpotifyIntegrationSubpage';
import { DiscordIntegrationSubpage } from './settings/DiscordIntegrationSubpage';
import { LastFmAuthDialog, ListenBrainzTokenDialog } from './settings/ScrobblingDialogs';

interface SettingsAccountIntegrationsProps {
  onBack: () => void;
}

type AccountSubPage = 'overview' | 'spotify' | 'discord';

function snapWindowScroll(top: number) {
  try {
    window.scrollTo({ top, behavior: 'instant' as ScrollBehavior });
  } catch {
    window.scrollTo(0, top);
  }
}

export const SettingsAccountIntegrations: React.FC<SettingsAccountIntegrationsProps> = ({
  onBack,
}) => {
  const {
    user,
    setAuthModalOpen,
    setAccountMenuOpen,
    logout,
    preferences,
    updatePreferences,
    ytMusicStatus,
    ytMusicConnecting,
    startYtMusicSignIn,
    disconnectYtMusic,
    spotifyStatus,
    spotifyConnecting,
    disconnectSpotify,
    discordStatus,
    listenBrainzStatus,
    lastFmStatus,
    refreshYtMusicStatus,
    syncYtMusicLibrary,
    pushToast,
  } = useWaveChord();

  const [subPage, setSubPage] = useState<AccountSubPage>('overview');
  const [scrolled, setScrolled] = useState(false);
  const [lbDialogOpen, setLbDialogOpen] = useState(false);
  const [lastFmDialogOpen, setLastFmDialogOpen] = useState(false);

  // TV Device-Code "Connect YouTube Music" Modal & Polling State
  const [ytmDeviceModalOpen, setYtmDeviceModalOpen] = useState(false);
  const [ytmDeviceLoading, setYtmDeviceLoading] = useState(false);
  const [ytmDeviceCode, setYtmDeviceCode] = useState<string>('');
  const [ytmVerificationUrl, setYtmVerificationUrl] = useState<string>('https://www.google.com/device');
  const [ytmPollIntervalSec, setYtmPollIntervalSec] = useState<number>(5);
  const [ytmDeviceError, setYtmDeviceError] = useState<string | null>(null);
  const [ytmCodeCopied, setYtmCodeCopied] = useState(false);
  const [ytmTvConnected, setYtmTvConnected] = useState(false);

  const startTvDeviceCodeFlow = useCallback(async () => {
    triggerHaptic('selection');
    setYtmDeviceModalOpen(true);
    setYtmDeviceLoading(true);
    setYtmDeviceError(null);
    setYtmCodeCopied(false);

    try {
      const data = await startYtmDeviceLogin();

      if (data.connected) {
        setYtmTvConnected(true);
        setYtmDeviceLoading(false);
        await refreshYtMusicStatus();
        await syncYtMusicLibrary();
        pushToast('YouTube Music is connected!', 'success');
        setYtmDeviceModalOpen(false);
        return;
      }

      if (!data.ok || !data.user_code) {
        setYtmDeviceError(
          data.error || 'Could not obtain a YouTube TV device code right now. Please try again.'
        );
        setYtmDeviceLoading(false);
        return;
      }

      setYtmDeviceCode(data.user_code);
      setYtmVerificationUrl(data.verification_url || 'https://www.google.com/device');
      setYtmPollIntervalSec(Math.max(3, Math.min(15, Number(data.interval) || 5)));
      setYtmDeviceLoading(false);
    } catch (err: any) {
      setYtmDeviceError(err?.message || 'Unable to start YouTube Music device-code login.');
      setYtmDeviceLoading(false);
    }
  }, [refreshYtMusicStatus, syncYtMusicLibrary, pushToast]);

  // Poll YTM status while the device code modal is open
  useEffect(() => {
    if (!ytmDeviceModalOpen || !ytmDeviceCode) return;
    let cancelled = false;

    const timer = window.setInterval(async () => {
      try {
        const status = await getYtmStatus();
        if (cancelled) return;

        if (status.connected) {
          setYtmTvConnected(true);
          window.clearInterval(timer);
          await refreshYtMusicStatus();
          await syncYtMusicLibrary();
          pushToast('Connected to YouTube Music on this device!', 'success');
          setYtmDeviceModalOpen(false);
        } else if (status.error && !status.authPending) {
          setYtmDeviceError(status.error);
        }
      } catch {
        // Ignore transient poll error
      }
    }, ytmPollIntervalSec * 1000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [
    ytmDeviceModalOpen,
    ytmDeviceCode,
    ytmPollIntervalSec,
    user?.uid,
    refreshYtMusicStatus,
    syncYtMusicLibrary,
    pushToast,
  ]);

  const savedOverviewScrollRef = useRef(0);
  const prevSubPageRef = useRef<AccountSubPage>('overview');

  useEffect(() => {
    const prev = prevSubPageRef.current;
    if (subPage !== 'overview') {
      snapWindowScroll(0);
    } else if (prev !== 'overview') {
      const target = savedOverviewScrollRef.current;
      requestAnimationFrame(() => {
        snapWindowScroll(target);
      });
    }
    prevSubPageRef.current = subPage;
  }, [subPage]);

  useEffect(() => {
    if (subPage !== 'overview') return;
    let rafId = 0;
    const readScroll = () => {
      rafId = 0;
      const next = (window.scrollY || window.pageYOffset || 0) > 6;
      setScrolled((prev) => (prev === next ? prev : next));
    };
    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(readScroll);
    };
    readScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [subPage]);

  const openSubPage = (next: Exclude<AccountSubPage, 'overview'>) => {
    savedOverviewScrollRef.current =
      window.scrollY ||
      window.pageYOffset ||
      document.documentElement?.scrollTop ||
      0;
    setSubPage(next);
  };

  if (subPage === 'spotify') {
    return <SpotifyIntegrationSubpage onBack={() => setSubPage('overview')} />;
  }

  if (subPage === 'discord') {
    return <DiscordIntegrationSubpage onBack={() => setSubPage('overview')} />;
  }

  const ytConnected = Boolean(ytMusicStatus?.connected);
  const ytProfile = ytMusicStatus?.activeProfile;
  const fallbackHandle = user?.email ? `@${user.email.split('@')[0]}` : undefined;

  const profileAvatar =
    user?.photoURL ||
    ytProfile?.avatarUrl ||
    spotifyStatus?.profile?.avatarUrl ||
    '';

  const profileName =
    user?.displayName ||
    ytProfile?.name ||
    user?.email?.split('@')[0] ||
    'Not signed in';

  const profileHandle =
    user?.email ||
    ytProfile?.handle ||
    fallbackHandle ||
    'Sign in to sync your library';

  const isSignedInAny = Boolean(user || ytConnected);
  const canUsePremiumAudio = Boolean(ytConnected && ytMusicStatus?.premiumVerified);
  const premiumAudioEnabled = Boolean(canUsePremiumAudio && preferences.ytMusicPremiumAudio);

  const premiumAudioSubtitle = !ytConnected
    ? 'Sign in with YouTube Music to check Premium audio quality (~256 kbps Opus for eligible accounts)'
    : ytMusicStatus?.premiumVerified
      ? 'I have Premium: stream the higher-quality ~256 kbps Opus instead of the standard 160 kbps'
      : ytMusicStatus?.premiumNotice ||
        'Using standard ~160 kbps web audio. Google OAuth cannot verify YouTube Premium entitlement in browsers.';

  const spotifySubtitle = spotifyStatus?.connected
    ? spotifyStatus.profile?.displayName
      ? `Connected · ${spotifyStatus.profile.displayName}`
      : 'Connected'
    : spotifyStatus?.expired
      ? 'Session expired · Tap to reconnect'
      : spotifyStatus?.configured === false
        ? 'Not configured'
        : spotifyConnecting
          ? 'Connecting...'
          : 'Tap to connect';

  const discordSubtitle =
    discordStatus?.connected && discordStatus.profile
      ? `Connected · ${discordStatus.profile.globalName || discordStatus.profile.username}`
      : discordStatus?.configured === false
        ? 'Not configured'
        : 'Tap to connect';

  const lbConnected = Boolean(listenBrainzStatus?.connected);
  const lbUsername = listenBrainzStatus?.username || preferences.listenBrainzUsername;
  const lbActive = Boolean(lbConnected && preferences.listenBrainzEnabled !== false);
  const lbSubtitle = lbConnected
    ? lbUsername
      ? `Connected as ${lbUsername}`
      : 'Connected'
    : 'Enter a token to enable';

  const lfmConnected = Boolean(lastFmStatus?.connected);
  const lfmUsername = lastFmStatus?.username || preferences.lastFmUsername;
  const lfmActive = Boolean(lfmConnected && preferences.lastFmEnabled !== false);
  const lfmSubtitle = lfmConnected
    ? lfmUsername
      ? `Connected as ${lfmUsername}`
      : 'Connected'
    : lastFmStatus?.configured === false
      ? 'Not configured'
      : 'Tap to sign in';

  const handleSignOutAll = async () => {
    triggerHaptic('medium');
    if (user) {
      await logout();
    } else if (ytConnected) {
      await disconnectYtMusic();
    }
  };

  const handleListenAsClick = () => {
    triggerHaptic('selection');
    if (isSignedInAny) {
      setAccountMenuOpen(true);
    } else {
      setAuthModalOpen(true);
    }
  };

  return (
    <div className="min-h-screen bg-white dark:bg-black text-zinc-950 dark:text-white select-none">
      {/* Progressive Frozen Glass Header Overlay */}
      <div
        aria-hidden="true"
        className={`fixed top-0 inset-x-0 z-30 pointer-events-none wc-top-frozen-glass transition-opacity duration-200 ${
          scrolled ? 'opacity-100' : 'opacity-0'
        }`}
        style={{ height: 'calc(env(safe-area-inset-top, 0px) + 72px)' }}
      />

      {/* Floating circular frosted Back button */}
      <div
        className="fixed top-0 inset-x-0 z-40 pointer-events-none"
        style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 12px)' }}
      >
        <div className="max-w-[780px] mx-auto px-4 sm:px-6 flex items-center">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Settings"
            className="pointer-events-auto w-11 h-11 rounded-full wc-floating-glass-btn flex items-center justify-center text-zinc-900 dark:text-white"
          >
            <AppIcon name="back" className="w-5 h-5" />
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="max-w-[780px] mx-auto px-4 sm:px-6 pt-[76px] pb-36 space-y-6">
        <header>
          <h1 className="text-[32px] font-extrabold tracking-[-0.025em] text-zinc-950 dark:text-white leading-[1.12]">
            Account &amp; integrations
          </h1>
        </header>

        {/* 1. Google / WaveChord Account Group */}
        <div>
          <div className="rounded-[22px] bg-[#F1F0F5] dark:bg-[var(--wc-surface)] border border-black/[0.03] dark:border-white/[0.06] overflow-hidden">
            {/* Profile identity row */}
            <div className="px-4 py-4 flex items-center gap-3.5">
              {profileAvatar ? (
                <img
                  src={profileAvatar}
                  alt={profileName}
                  referrerPolicy="no-referrer"
                  className="w-[52px] h-[52px] rounded-full object-cover bg-zinc-200 dark:bg-zinc-800 shrink-0"
                />
              ) : (
                <div className="w-[52px] h-[52px] rounded-full bg-black/[0.07] dark:bg-white/[0.09] flex items-center justify-center shrink-0">
                  <User className="w-6 h-6 text-zinc-600 dark:text-zinc-300" />
                </div>
              )}

              <div className="min-w-0 flex-1">
                <p className="text-[18px] font-bold tracking-tight text-zinc-950 dark:text-white truncate leading-snug">
                  {profileName}
                </p>
                <p className="text-[13.5px] text-zinc-500 dark:text-zinc-400 truncate leading-snug mt-0.5">
                  {profileHandle}
                </p>
              </div>
            </div>

            <div className="h-[1px] bg-black/[0.055] dark:bg-white/[0.06]" />

            {/* Listen as */}
            <button
              type="button"
              onClick={handleListenAsClick}
              className="w-full min-h-[54px] flex items-center gap-3.5 px-4 py-3.5 text-left hover:bg-black/[0.035] active:bg-black/[0.06] dark:hover:bg-white/[0.035] dark:active:bg-white/[0.06] transition-colors"
            >
              <span className="w-7 flex items-center justify-center shrink-0 text-zinc-950 dark:text-zinc-100">
                <CircleUserRound className="w-[21px] h-[21px]" strokeWidth={1.85} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15.5px] font-medium text-zinc-950 dark:text-zinc-100 leading-snug">
                  Listen as
                </p>
                <p className="mt-0.5 text-[13px] text-zinc-500 dark:text-zinc-400 truncate leading-snug">
                  {ytProfile?.name || (user ? user.displayName || user.email : 'Sign in or switch profile')}
                </p>
              </div>
              <ChevronRight className="w-[18px] h-[18px] text-zinc-400 dark:text-zinc-500 shrink-0 -mr-0.5" />
            </button>

            <div className="h-[1px] bg-black/[0.055] dark:bg-white/[0.06] ml-[58px]" />

            {/* Connect YouTube Music row (TV Device-Code flow + Google OAuth support) */}
            {!ytConnected && !ytmTvConnected && (
              <>
                <button
                  type="button"
                  disabled={ytMusicConnecting || ytmDeviceLoading}
                  onClick={startTvDeviceCodeFlow}
                  className="w-full min-h-[54px] flex items-center gap-3.5 px-4 py-3.5 text-left hover:bg-black/[0.035] active:bg-black/[0.06] dark:hover:bg-white/[0.035] dark:active:bg-white/[0.06] transition-colors disabled:opacity-55"
                >
                  <span className="w-7 flex items-center justify-center shrink-0 text-zinc-950 dark:text-zinc-100">
                    <YouTubeMusicBrandIcon className="w-[21px] h-[21px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-[15.5px] font-medium text-zinc-950 dark:text-zinc-100 leading-snug">
                      {ytMusicConnecting || ytmDeviceLoading
                        ? 'Connecting YouTube Music...'
                        : 'Connect YouTube Music'}
                    </p>
                    <p className="mt-0.5 text-[13px] text-zinc-500 dark:text-zinc-400 truncate leading-snug">
                      Sign in with Google device code (google.com/device)
                    </p>
                  </div>
                  <ChevronRight className="w-[18px] h-[18px] text-zinc-400 dark:text-zinc-500 shrink-0 -mr-0.5" />
                </button>
                <div className="h-[1px] bg-black/[0.055] dark:bg-white/[0.06] ml-[58px]" />
              </>
            )}

            {/* YouTube Premium audio toggle */}
            <div className={`w-full flex items-center gap-3.5 px-4 py-3.5 ${!canUsePremiumAudio ? 'opacity-65' : ''}`}>
              <span className="w-7 flex items-center justify-center shrink-0 text-zinc-950 dark:text-zinc-100">
                <Sparkles className="w-[20px] h-[20px]" strokeWidth={1.85} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15.5px] font-medium text-zinc-950 dark:text-zinc-100 leading-snug">
                  YouTube Premium audio
                </p>
                <p className="mt-0.5 text-[13px] text-zinc-500 dark:text-zinc-400 leading-[1.35]">
                  {premiumAudioSubtitle}
                </p>
              </div>
              <SettingsSwitch
                checked={premiumAudioEnabled}
                disabled={!canUsePremiumAudio}
                onChange={(val) => {
                  if (!canUsePremiumAudio) {
                    pushToast(
                      ytMusicStatus?.premiumNotice ||
                        'Higher-bitrate YouTube Premium audio requires a verified Premium entitlement.',
                      'info'
                    );
                    return;
                  }
                  updatePreferences({ ytMusicPremiumAudio: val });
                }}
                label="YouTube Premium audio"
              />
            </div>

            {(ytConnected || ytmTvConnected) && (
              <>
                <div className="h-[1px] bg-black/[0.055] dark:bg-white/[0.06]" />
                <button
                  type="button"
                  onClick={async () => {
                    setYtmTvConnected(false);
                    setYtmDeviceCode('');
                    await disconnectYtMusic();
                  }}
                  className="w-full py-3.5 text-[15.5px] font-medium text-zinc-950 dark:text-white hover:bg-black/[0.035] active:bg-black/[0.06] dark:hover:bg-white/[0.035] dark:active:bg-white/[0.06] transition-colors text-center"
                >
                  Disconnect YouTube Music
                </button>
              </>
            )}

            <div className="h-[1px] bg-black/[0.055] dark:bg-white/[0.06]" />

            {/* Centered Sign out / Sign in footer button */}
            {isSignedInAny ? (
              <button
                type="button"
                onClick={handleSignOutAll}
                className="w-full py-3.5 text-[15.5px] font-medium text-zinc-950 dark:text-white hover:bg-black/[0.035] active:bg-black/[0.06] dark:hover:bg-white/[0.035] dark:active:bg-white/[0.06] transition-colors text-center"
              >
                Sign out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setAuthModalOpen(true)}
                className="w-full py-3.5 text-[15.5px] font-medium text-zinc-950 dark:text-white hover:bg-black/[0.035] active:bg-black/[0.06] dark:hover:bg-white/[0.035] dark:active:bg-white/[0.06] transition-colors text-center"
              >
                Sign in
              </button>
            )}
          </div>
          <p className="mt-2 px-1 text-[12.5px] text-zinc-500 dark:text-zinc-400 leading-[1.35]">
            A Google account can have Personal and Brand profiles. Each has its own library, likes and history.
          </p>
        </div>

        {/* 2. SPOTIFY */}
        <div>
          <SettingsSectionTitle>SPOTIFY</SettingsSectionTitle>
          <div className="rounded-[22px] bg-[#F1F0F5] dark:bg-[var(--wc-surface)] border border-black/[0.03] dark:border-white/[0.06] overflow-hidden">
            <button
              type="button"
              onClick={() => openSubPage('spotify')}
              className="w-full min-h-[56px] flex items-center gap-3.5 px-4 py-3.5 text-left hover:bg-black/[0.035] active:bg-black/[0.06] dark:hover:bg-white/[0.035] dark:active:bg-white/[0.06] transition-colors"
            >
              <span className="w-7 flex items-center justify-center shrink-0 text-zinc-950 dark:text-white">
                <SpotifyBrandIcon className="w-[22px] h-[22px]" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15.5px] font-medium text-zinc-950 dark:text-zinc-100 leading-snug">
                  Spotify
                </p>
                <p className="mt-0.5 text-[13px] text-zinc-500 dark:text-zinc-400 truncate leading-snug">
                  {spotifySubtitle}
                </p>
              </div>
              <ChevronRight className="w-[18px] h-[18px] text-zinc-400 dark:text-zinc-500 shrink-0 -mr-0.5" />
            </button>

            {spotifyStatus?.connected && (
              <>
                <div className="h-[1px] bg-black/[0.055] dark:bg-white/[0.06]" />
                <button
                  type="button"
                  onClick={disconnectSpotify}
                  className="w-full py-3.5 text-[15.5px] font-medium text-zinc-950 dark:text-white hover:bg-black/[0.035] active:bg-black/[0.06] dark:hover:bg-white/[0.035] dark:active:bg-white/[0.06] transition-colors text-center"
                >
                  Disconnect
                </button>
              </>
            )}
          </div>
          <p className="mt-2 px-1 text-[12.5px] text-zinc-500 dark:text-zinc-400 leading-[1.35]">
            {spotifyStatus?.isPremium
              ? 'Sign in to load your playlists and Spotify Premium playback.'
              : 'Sign in to load your playlists. Playback uses YouTube Music.'}
          </p>
        </div>

        {/* 3. RICH PRESENCE */}
        <div>
          <SettingsSectionTitle>RICH PRESENCE</SettingsSectionTitle>
          <div className="rounded-[22px] bg-[#F1F0F5] dark:bg-[var(--wc-surface)] border border-black/[0.03] dark:border-white/[0.06] overflow-hidden">
            <button
              type="button"
              onClick={() => openSubPage('discord')}
              className="w-full min-h-[56px] flex items-center gap-3.5 px-4 py-3.5 text-left hover:bg-black/[0.035] active:bg-black/[0.06] dark:hover:bg-white/[0.035] dark:active:bg-white/[0.06] transition-colors"
            >
              <span className="w-7 flex items-center justify-center shrink-0 text-zinc-950 dark:text-white">
                <DiscordBrandIcon className="w-[22px] h-[22px]" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15.5px] font-medium text-zinc-950 dark:text-zinc-100 leading-snug">
                  Discord
                </p>
                <p className="mt-0.5 text-[13px] text-zinc-500 dark:text-zinc-400 truncate leading-snug">
                  {discordSubtitle}
                </p>
              </div>
              <ChevronRight className="w-[18px] h-[18px] text-zinc-400 dark:text-zinc-500 shrink-0 -mr-0.5" />
            </button>
          </div>
          <p className="mt-2 px-1 text-[12.5px] text-zinc-500 dark:text-zinc-400 leading-[1.35]">
            Show what you are playing on your Discord profile.
          </p>
        </div>

        {/* 4. SCROBBLING */}
        <div>
          <SettingsSectionTitle>SCROBBLING</SettingsSectionTitle>
          <div className="rounded-[22px] bg-[#F1F0F5] dark:bg-[var(--wc-surface)] border border-black/[0.03] dark:border-white/[0.06] overflow-hidden">
            {/* ListenBrainz */}
            <div className="min-h-[56px] flex items-center gap-3.5 px-4 py-3.5">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setLbDialogOpen(true);
                }}
                className="flex-1 min-w-0 flex items-center gap-3.5 text-left hover:opacity-85 transition-opacity"
              >
                <span className="w-7 flex items-center justify-center shrink-0 text-zinc-950 dark:text-zinc-100">
                  <Cloud className="w-[21px] h-[21px]" strokeWidth={1.85} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15.5px] font-medium text-zinc-950 dark:text-zinc-100 leading-snug">
                    ListenBrainz
                  </p>
                  <p className="mt-0.5 text-[13px] text-zinc-500 dark:text-zinc-400 truncate leading-snug">
                    {lbSubtitle}
                  </p>
                </div>
              </button>
              <SettingsSwitch
                checked={lbActive}
                onChange={(next) => {
                  if (!lbConnected) {
                    setLbDialogOpen(true);
                  } else {
                    updatePreferences({ listenBrainzEnabled: next });
                  }
                }}
                label="ListenBrainz"
              />
            </div>

            <div className="h-[1px] bg-black/[0.055] dark:bg-white/[0.06] ml-[58px]" />

            {/* Last.fm */}
            <div className="min-h-[56px] flex items-center gap-3.5 px-4 py-3.5">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic('selection');
                  setLastFmDialogOpen(true);
                }}
                className="flex-1 min-w-0 flex items-center gap-3.5 text-left hover:opacity-85 transition-opacity"
              >
                <span className="w-7 flex items-center justify-center shrink-0 text-zinc-950 dark:text-zinc-100">
                  <History className="w-[21px] h-[21px]" strokeWidth={1.85} />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-[15.5px] font-medium text-zinc-950 dark:text-zinc-100 leading-snug">
                    Last.fm
                  </p>
                  <p className="mt-0.5 text-[13px] text-zinc-500 dark:text-zinc-400 truncate leading-snug">
                    {lfmSubtitle}
                  </p>
                </div>
              </button>
              <SettingsSwitch
                checked={lfmActive}
                onChange={(next) => {
                  if (!lfmConnected) {
                    setLastFmDialogOpen(true);
                  } else {
                    updatePreferences({ lastFmEnabled: next });
                  }
                }}
                label="Last.fm"
              />
            </div>
          </div>
          <p className="mt-2 px-1 text-[12.5px] text-zinc-500 dark:text-zinc-400 leading-[1.35]">
            Scrobble your listens to Last.fm and ListenBrainz.
          </p>
        </div>
      </div>

      {/* Centered Scrobbling Dialogs */}
      <ListenBrainzTokenDialog open={lbDialogOpen} onClose={() => setLbDialogOpen(false)} />
      <LastFmAuthDialog open={lastFmDialogOpen} onClose={() => setLastFmDialogOpen(false)} />

      {/* Connect YouTube Music — TV Device-Code Sign-In Dialog */}
      {ytmDeviceModalOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            className="fixed inset-0 z-[150] flex items-center justify-center px-5 bg-black/45 backdrop-blur-md animate-fadeIn select-none"
            onClick={() => setYtmDeviceModalOpen(false)}
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-[350px] rounded-[28px] bg-white/95 dark:bg-[#1C1C1E]/95 backdrop-blur-2xl border border-black/[0.06] dark:border-white/[0.09] shadow-2xl overflow-hidden text-zinc-950 dark:text-white"
            >
              <div className="px-6 pt-6 pb-5 text-center">
                <div className="w-11 h-11 rounded-full bg-black/[0.05] dark:bg-white/[0.08] flex items-center justify-center mx-auto mb-3">
                  <YouTubeMusicBrandIcon className="w-6 h-6" />
                </div>
                <h2 className="text-[19px] font-bold tracking-tight leading-snug">
                  Connect YouTube Music
                </h2>
                <p className="mt-1.5 text-[13px] text-zinc-600 dark:text-zinc-300 leading-[1.38]">
                  Open{' '}
                  <a
                    href={ytmVerificationUrl || 'https://www.google.com/device'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold underline text-zinc-950 dark:text-white"
                  >
                    google.com/device
                  </a>{' '}
                  and enter the code below to connect your YouTube Music account.
                </p>

                {ytmDeviceLoading ? (
                  <div className="mt-5 py-6 rounded-[18px] bg-black/[0.04] dark:bg-white/[0.06] flex flex-col items-center justify-center gap-2">
                    <Loader2 className="w-6 h-6 animate-spin text-zinc-500" />
                    <span className="text-[13px] text-zinc-500 dark:text-zinc-400">
                      Requesting device code...
                    </span>
                  </div>
                ) : ytmDeviceCode ? (
                  <div className="mt-4">
                    <div className="rounded-[18px] bg-black/[0.045] dark:bg-white/[0.07] px-4 py-3.5 flex items-center justify-between gap-2">
                      <span className="font-mono text-[22px] font-bold tracking-[0.14em] text-zinc-950 dark:text-white select-all">
                        {ytmDeviceCode}
                      </span>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await navigator.clipboard.writeText(ytmDeviceCode);
                            setYtmCodeCopied(true);
                            pushToast('Device code copied to clipboard.', 'success');
                            setTimeout(() => setYtmCodeCopied(false), 2000);
                          } catch {
                            pushToast(`Code: ${ytmDeviceCode}`, 'info');
                          }
                        }}
                        className="px-3 py-1.5 rounded-full bg-black/[0.07] dark:bg-white/[0.11] text-[12.5px] font-semibold flex items-center gap-1.5 hover:opacity-85 transition-opacity"
                      >
                        {ytmCodeCopied ? (
                          <>
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                            Copied
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            Copy
                          </>
                        )}
                      </button>
                    </div>

                    <div className="mt-3 flex items-center justify-center gap-2 text-[12px] text-zinc-500 dark:text-zinc-400">
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Waiting for verification on google.com/device...</span>
                    </div>
                  </div>
                ) : null}

                {ytmDeviceError && (
                  <p className="mt-3 text-[12.5px] font-medium text-[#D93829] dark:text-[#FF6961] leading-snug">
                    {ytmDeviceError}
                  </p>
                )}
              </div>

              <div className="border-t border-black/[0.07] dark:border-white/[0.08]">
                <a
                  href={ytmVerificationUrl || 'https://www.google.com/device'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="w-full h-[48px] text-[15.5px] font-semibold text-zinc-950 dark:text-white hover:bg-black/[0.04] dark:hover:bg-white/[0.05] transition-colors flex items-center justify-center gap-1.5"
                >
                  <span>Open google.com/device</span>
                  <ExternalLink className="w-4 h-4 opacity-70" />
                </a>
              </div>

              <div className="border-t border-black/[0.07] dark:border-white/[0.08]">
                <button
                  type="button"
                  onClick={() => setYtmDeviceModalOpen(false)}
                  className="w-full h-[48px] text-[16px] font-semibold text-zinc-950 dark:text-white hover:bg-black/[0.04] dark:hover:bg-white/[0.05] transition-colors flex items-center justify-center"
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};

