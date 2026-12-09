import React, { useEffect, useState } from 'react';
import { AudioLines, ChevronRight, Music, SlidersHorizontal, Tag } from 'lucide-react';
import { useWaveChord } from '../../context/WaveChordContext';
import { AppIcon } from '../AppIcon';
import { DiscordBrandIcon } from '../BrandIcons';
import { SettingsSectionTitle, SettingsSwitch } from './SettingsPrimitives';

interface DiscordIntegrationSubpageProps {
  onBack: () => void;
}

function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s < 10 ? '0' : ''}${s}`;
}

export const DiscordIntegrationSubpage: React.FC<DiscordIntegrationSubpageProps> = ({
  onBack,
}) => {
  const {
    discordStatus,
    discordConnecting,
    connectDiscord,
    disconnectDiscord,
    preferences,
    updatePreferences,
    currentTrack,
    currentTime,
    duration,
    activeAudioInfo,
  } = useWaveChord();

  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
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
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onBack();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onBack]);

  const isConnected = Boolean(discordStatus?.connected && discordStatus.profile);
  const isConfigured = discordStatus?.configured !== false;
  const noticeDismissed = Boolean(preferences.discordNoticeDismissed);
  const leadWithSong = Boolean(preferences.discordLeadWithSong);
  const showAudioQuality = preferences.discordShowAudioQuality !== false;
  const customizeCard = Boolean(preferences.discordCustomizeCard);
  const showListenBtn = preferences.discordShowListenButton !== false;
  const showVisitBtn = preferences.discordShowVisitButton !== false;

  const activityHeader =
    customizeCard && preferences.discordCustomActivityPrefix?.trim()
      ? preferences.discordCustomActivityPrefix.trim().toUpperCase()
      : 'LISTENING TO WAVECHORD';

  const qualityLabel = (() => {
    if (!showAudioQuality) return '';
    if (activeAudioInfo) {
      const bitSpec =
        activeAudioInfo.bitDepth && activeAudioInfo.sampleRateHz
          ? `${activeAudioInfo.bitDepth}-bit/${Math.round(activeAudioInfo.sampleRateHz / 1000)}kHz `
          : activeAudioInfo.bitrateKbps
            ? `${activeAudioInfo.bitrateKbps} kbps `
            : '';
      return `${bitSpec}${activeAudioInfo.codec}`.trim();
    }
    return currentTrack?.capabilities?.qualityLabel || '';
  })();

  const trackDuration = duration > 0 ? duration : currentTrack?.duration || 0;
  const progressPct =
    trackDuration > 0 ? Math.min(100, Math.max(0, (currentTime / trackDuration) * 100)) : 0;

  const primaryLine = currentTrack
    ? leadWithSong
      ? currentTrack.title
      : currentTrack.artist
    : 'No song playing';
  const secondaryLine = currentTrack
    ? leadWithSong
      ? currentTrack.artist
      : currentTrack.title
    : 'Start playback in WaveChord to preview';

  const externalListenUrl = (() => {
    if (!currentTrack) return null;
    if (
      currentTrack.externalUrl &&
      /^https?:\/\//i.test(currentTrack.externalUrl)
    ) {
      return currentTrack.externalUrl;
    }
    if (currentTrack.videoId) {
      return `https://music.youtube.com/watch?v=${encodeURIComponent(currentTrack.videoId)}`;
    }
    return null;
  })();

  const listenButtonLabel =
    currentTrack?.provider === 'spotify' ? 'Listen on Spotify' : 'Listen on YouTube Music';

  const waveChordOrigin =
    typeof window !== 'undefined' ? window.location.origin : '/';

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
            aria-label="Back to Account & integrations"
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
            Discord
          </h1>
        </header>

        {/* Connection Card (Official OAuth2 only — never raw tokens) */}
        <div>
          <div className="rounded-[22px] bg-[#F1F0F5] dark:bg-[var(--wc-surface)] border border-black/[0.03] dark:border-white/[0.06] overflow-hidden">
            {isConnected ? (
              <>
                <div className="flex items-center gap-3.5 px-4 py-3.5">
                  {discordStatus?.profile?.avatarUrl ? (
                    <img
                      src={discordStatus.profile.avatarUrl}
                      alt={discordStatus.profile.globalName || discordStatus.profile.username}
                      referrerPolicy="no-referrer"
                      className="w-12 h-12 rounded-full object-cover bg-zinc-200 dark:bg-zinc-800 shrink-0"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-black/[0.06] dark:bg-white/[0.09] flex items-center justify-center shrink-0">
                      <DiscordBrandIcon className="w-6 h-6 text-zinc-700 dark:text-zinc-200" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[16px] font-bold text-zinc-950 dark:text-white truncate">
                      {discordStatus?.profile?.globalName || discordStatus?.profile?.username}
                    </p>
                    <p className="text-[13.5px] text-zinc-500 dark:text-zinc-400 truncate">
                      @{discordStatus?.profile?.username} · Connected
                    </p>
                  </div>
                </div>
                <div className="h-[1px] bg-black/[0.055] dark:bg-white/[0.06]" />
                <button
                  type="button"
                  onClick={disconnectDiscord}
                  className="w-full py-3.5 text-[15.5px] font-medium text-zinc-950 dark:text-white hover:bg-black/[0.035] active:bg-black/[0.06] dark:hover:bg-white/[0.035] dark:active:bg-white/[0.06] transition-colors text-center"
                >
                  Disconnect
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={!isConfigured || discordConnecting}
                onClick={connectDiscord}
                className="w-full flex items-center gap-3.5 px-4 py-3.5 text-left hover:bg-black/[0.035] active:bg-black/[0.06] dark:hover:bg-white/[0.035] dark:active:bg-white/[0.06] transition-colors disabled:opacity-55"
              >
                <div className="w-12 h-12 rounded-full bg-black/[0.06] dark:bg-white/[0.09] flex items-center justify-center shrink-0">
                  <DiscordBrandIcon className="w-6 h-6 text-zinc-700 dark:text-zinc-200" />
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[16px] font-bold text-zinc-950 dark:text-white leading-snug">
                    {discordConnecting ? 'Connecting...' : 'Not connected'}
                  </p>
                  <p className="text-[13.5px] text-zinc-500 dark:text-zinc-400 leading-snug truncate">
                    {isConfigured
                      ? 'Tap to sign in with Discord'
                      : 'Discord OAuth credentials are not configured'}
                  </p>
                </div>
                {isConfigured && (
                  <ChevronRight className="w-[18px] h-[18px] text-zinc-400 dark:text-zinc-500 shrink-0" />
                )}
              </button>
            )}
          </div>
          <p className="mt-2 px-1 text-[12.5px] text-zinc-500 dark:text-zinc-400 leading-[1.35]">
            Signing in opens Discord&apos;s official authorization page. Nothing is typed into WaveChord.
          </p>
        </div>

        {/* Dismissible Info Card Explaining Browser RPC Scope */}
        {!noticeDismissed && (
          <div className="rounded-[20px] bg-[#F1F0F5] dark:bg-[var(--wc-surface)] border border-black/[0.03] dark:border-white/[0.06] p-4">
            <p className="text-[13.5px] leading-[1.45] text-zinc-700 dark:text-zinc-300">
              Web browsers cannot connect directly to the Discord desktop app&apos;s local RPC socket to broadcast live listening status. Connect your Discord account with official OAuth and customize &amp; preview your Rich Presence card below.
            </p>
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={() => updatePreferences({ discordNoticeDismissed: true })}
                className="px-2 py-1 text-[14.5px] font-semibold text-zinc-950 dark:text-white hover:opacity-75 transition-opacity"
              >
                Got it
              </button>
            </div>
          </div>
        )}

        {/* RICH PRESENCE Controls */}
        <div>
          <SettingsSectionTitle>RICH PRESENCE</SettingsSectionTitle>
          <div className="rounded-[22px] bg-[#F1F0F5] dark:bg-[var(--wc-surface)] border border-black/[0.03] dark:border-white/[0.06] overflow-hidden">
            {/* Row 1: Show what I am playing (disabled honestly for web browser RPC limitation) */}
            <div className="flex items-center gap-3.5 px-4 py-3.5 opacity-60">
              <span className="w-7 flex items-center justify-center shrink-0 text-zinc-500 dark:text-zinc-400">
                <DiscordBrandIcon className="w-[21px] h-[21px]" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15.5px] font-medium text-zinc-950 dark:text-zinc-100 leading-snug">
                  Show what I am playing
                </p>
                <p className="mt-0.5 text-[12.5px] text-zinc-500 dark:text-zinc-400 leading-snug">
                  {isConnected
                    ? 'Live desktop RPC requires the desktop companion'
                    : 'Connect an account first · Desktop RPC unavailable in browsers'}
                </p>
              </div>
              <SettingsSwitch
                checked={false}
                disabled
                onChange={() => {}}
                label="Show what I am playing"
              />
            </div>

            <div className="h-[1px] bg-black/[0.055] dark:bg-white/[0.06] ml-[58px]" />

            {/* Row 2: Lead with the song */}
            <div className="flex items-center gap-3.5 px-4 py-3.5">
              <span className="w-7 flex items-center justify-center shrink-0 text-zinc-950 dark:text-zinc-100">
                <Tag className="w-[20px] h-[20px]" strokeWidth={1.85} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15.5px] font-medium text-zinc-950 dark:text-zinc-100 leading-snug">
                  Lead with the song
                </p>
                <p className="mt-0.5 text-[12.5px] text-zinc-500 dark:text-zinc-400 leading-snug">
                  Puts the title on the bold line instead of the artist
                </p>
              </div>
              <SettingsSwitch
                checked={leadWithSong}
                onChange={(val) => updatePreferences({ discordLeadWithSong: val })}
                label="Lead with the song"
              />
            </div>

            <div className="h-[1px] bg-black/[0.055] dark:bg-white/[0.06] ml-[58px]" />

            {/* Row 3: Show audio quality */}
            <div className="flex items-center gap-3.5 px-4 py-3.5">
              <span className="w-7 flex items-center justify-center shrink-0 text-zinc-950 dark:text-zinc-100">
                <AudioLines className="w-[20px] h-[20px]" strokeWidth={1.85} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15.5px] font-medium text-zinc-950 dark:text-zinc-100 leading-snug">
                  Show audio quality
                </p>
                <p className="mt-0.5 text-[12.5px] text-zinc-500 dark:text-zinc-400 leading-snug">
                  Hi-Res, lossless and Dolby specs on the presence card
                </p>
              </div>
              <SettingsSwitch
                checked={showAudioQuality}
                onChange={(val) => updatePreferences({ discordShowAudioQuality: val })}
                label="Show audio quality"
              />
            </div>

            <div className="h-[1px] bg-black/[0.055] dark:bg-white/[0.06] ml-[58px]" />

            {/* Row 4: Customize the card */}
            <div className="flex items-center gap-3.5 px-4 py-3.5">
              <span className="w-7 flex items-center justify-center shrink-0 text-zinc-950 dark:text-zinc-100">
                <SlidersHorizontal className="w-[20px] h-[20px]" strokeWidth={1.85} />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[15.5px] font-medium text-zinc-950 dark:text-zinc-100 leading-snug">
                  Customize the card
                </p>
                <p className="mt-0.5 text-[12.5px] text-zinc-500 dark:text-zinc-400 leading-snug">
                  Status, wording and both buttons
                </p>
              </div>
              <SettingsSwitch
                checked={customizeCard}
                onChange={(val) => updatePreferences({ discordCustomizeCard: val })}
                label="Customize the card"
              />
            </div>

            {customizeCard && (
              <>
                <div className="h-[1px] bg-black/[0.055] dark:bg-white/[0.06] ml-[58px]" />
                <div className="px-4 py-3.5 space-y-3 bg-black/[0.025] dark:bg-white/[0.025]">
                  <div>
                    <label className="block text-[12px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                      Activity heading
                    </label>
                    <input
                      type="text"
                      value={preferences.discordCustomActivityPrefix ?? ''}
                      onChange={(e) =>
                        updatePreferences({ discordCustomActivityPrefix: e.target.value.slice(0, 48) })
                      }
                      placeholder="LISTENING TO WAVECHORD"
                      className="w-full rounded-xl bg-white dark:bg-black/50 border border-black/[0.08] dark:border-white/[0.08] px-3 py-2 text-[13.5px] text-zinc-950 dark:text-white placeholder:text-zinc-400 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[12px] font-medium text-zinc-600 dark:text-zinc-400 mb-1">
                      Custom status line (optional)
                    </label>
                    <input
                      type="text"
                      value={preferences.discordCustomStatusText ?? ''}
                      onChange={(e) =>
                        updatePreferences({ discordCustomStatusText: e.target.value.slice(0, 64) })
                      }
                      placeholder="e.g. Late night mix"
                      className="w-full rounded-xl bg-white dark:bg-black/50 border border-black/[0.08] dark:border-white/[0.08] px-3 py-2 text-[13.5px] text-zinc-950 dark:text-white placeholder:text-zinc-400 focus:outline-none"
                    />
                  </div>
                  <div className="flex items-center justify-between pt-1">
                    <span className="text-[13.5px] font-medium text-zinc-800 dark:text-zinc-200">
                      Show Listen button
                    </span>
                    <SettingsSwitch
                      checked={showListenBtn}
                      onChange={(val) => updatePreferences({ discordShowListenButton: val })}
                      label="Show Listen button"
                    />
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-[13.5px] font-medium text-zinc-800 dark:text-zinc-200">
                      Show Visit WaveChord button
                    </span>
                    <SettingsSwitch
                      checked={showVisitBtn}
                      onChange={(val) => updatePreferences({ discordShowVisitButton: val })}
                      label="Show Visit WaveChord button"
                    />
                  </div>
                </div>
              </>
            )}
          </div>
          <p className="mt-2 px-1 text-[12.5px] text-zinc-500 dark:text-zinc-400 leading-[1.35]">
            The card updates when the track, position or playback state changes. It clears when playback stops.
          </p>
        </div>

        {/* PREVIEW Card */}
        <div>
          <SettingsSectionTitle>PREVIEW</SettingsSectionTitle>
          <div className="rounded-[22px] bg-[#F1F0F5] dark:bg-[var(--wc-surface)] border border-black/[0.03] dark:border-white/[0.06] p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-bold uppercase tracking-[0.04em] text-zinc-950 dark:text-white truncate">
                {activityHeader}
              </p>
              {qualityLabel && (
                <span className="text-[11px] font-semibold text-zinc-500 dark:text-zinc-400 shrink-0">
                  {qualityLabel}
                </span>
              )}
            </div>

            <div className="mt-3 flex items-center gap-3.5">
              {currentTrack?.artwork ? (
                <img
                  src={currentTrack.artwork}
                  alt={currentTrack.title}
                  referrerPolicy="no-referrer"
                  className="w-[72px] h-[72px] rounded-[12px] object-cover bg-zinc-200 dark:bg-zinc-900 shrink-0"
                />
              ) : (
                <div className="w-[72px] h-[72px] rounded-[12px] bg-black/[0.06] dark:bg-white/[0.08] flex items-center justify-center shrink-0">
                  <Music className="w-7 h-7 text-zinc-500 dark:text-zinc-400" />
                </div>
              )}

              <div className="min-w-0 flex-1">
                <p className="text-[15px] font-bold text-zinc-950 dark:text-white truncate leading-snug">
                  {primaryLine}
                </p>
                <p className="text-[13.5px] text-zinc-600 dark:text-zinc-300 truncate leading-snug mt-0.5">
                  {secondaryLine}
                </p>
                {customizeCard && preferences.discordCustomStatusText?.trim() && (
                  <p className="text-[12px] text-zinc-500 dark:text-zinc-400 truncate mt-0.5">
                    {preferences.discordCustomStatusText.trim()}
                  </p>
                )}

                <div className="mt-2.5 h-[3px] w-full rounded-full bg-black/[0.12] dark:bg-white/[0.14] overflow-hidden">
                  <div
                    className="h-full rounded-full bg-zinc-950 dark:bg-white transition-all duration-300"
                    style={{ width: `${progressPct}%` }}
                  />
                </div>
                <div className="mt-1 flex items-center justify-between text-[11.5px] font-medium text-zinc-500 dark:text-zinc-400 tabular-nums">
                  <span>{formatTime(currentTime)}</span>
                  <span>{formatTime(trackDuration)}</span>
                </div>
              </div>
            </div>

            {(showListenBtn && externalListenUrl) || showVisitBtn ? (
              <div className="mt-3.5 space-y-2">
                {showListenBtn && externalListenUrl && (
                  <a
                    href={externalListenUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block w-full py-2.5 rounded-[12px] bg-black/[0.06] hover:bg-black/[0.09] dark:bg-white/[0.08] dark:hover:bg-white/[0.12] transition-colors text-center text-[13.5px] font-semibold text-zinc-950 dark:text-white"
                  >
                    {listenButtonLabel}
                  </a>
                )}
                {showVisitBtn && (
                  <a
                    href={waveChordOrigin}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block w-full py-2.5 rounded-[12px] bg-black/[0.06] hover:bg-black/[0.09] dark:bg-white/[0.08] dark:hover:bg-white/[0.12] transition-colors text-center text-[13.5px] font-semibold text-zinc-950 dark:text-white"
                  >
                    Visit WaveChord
                  </a>
                )}
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
};
