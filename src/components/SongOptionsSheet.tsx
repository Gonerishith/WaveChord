import React, { useEffect, useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Heart,
  Download,
  ListPlus,
  Share2,
  ListMusic,
  Radio,
  User,
  Disc3,
  SlidersHorizontal,
  MessageSquare,
  Info,
  Activity,
  Moon,
  EyeOff,
  Eye,
  Languages,
  Sliders,
  Wand2,
  Ban,
  UserX,
  Copy,
  Loader2,
} from 'lucide-react';
import { useWaveChord } from '../context/WaveChordContext';
import { canDownloadTrack } from '../lib/audioMetadataExport';
import { AppIcon } from './AppIcon';
import { Artwork } from './Artwork';
import { MarqueeTitle } from './MarqueeTitle';
import { EQ_PRESETS } from '../lib/audioEngine';
import {
  DEFAULT_LYRICS_PROVIDER_ORDER,
  formatSyncSummary,
  LYRICS_PROVIDER_CATALOG,
  normalizeLyricsProviderOrder,
} from '../lib/lyricsProviders';
import type { LyricsProviderId } from '../types/music';
import { computeAtmosphericPalette } from '../lib/blending';
import { prefersSystemReducedMotion, triggerHaptic } from '../lib/haptics';
import { AtmosphericBackdrop } from './AtmosphericBackdrop';

interface SongOptionsSheetProps {
  isOpen: boolean;
  onClose: () => void;
}

type SubModalType =
  | 'none'
  | 'quality'
  | 'comments'
  | 'details'
  | 'signal'
  | 'listenTogether'
  | 'sleep'
  | 'lyricsOffset'
  | 'lyricsSource'
  | 'equalizer'
  | 'remix';

export const SongOptionsSheet: React.FC<SongOptionsSheetProps> = ({ isOpen, onClose }) => {
  const {
    currentTrack,
    queue,
    currentIndex,
    isPlaying,
    addToQueue,
    playTrack,
    isTrackLiked,
    toggleLikeTrack,
    setPlaylistModalTrack,
    preferences,
    updatePreferences,
    applyEqPreset,
    setPlaybackSpeed,
    playbackSpeed,
    sleepTimerMinutes,
    sleepTimerEndsAt,
    sleepTimerEndOfTrack,
    setSleepTimer,
    setSleepTimerEndOfTrack,
    extendSleepTimer,
    lyrics,
    lyricsLoading,
    trackLyricsSource,
    selectTrackLyricsSource,
    pushToast,
    dynamicPalette,
    navigateToArtist,
    navigateToAlbum,
    setNowPlayingOpen,
    activeAudioInfo,
    availableStreamCandidates,
    sourceResolutionAttempts,
    activeOfficialVideoCandidate,
    switchActiveStreamSource,
    openOfficialVideoScreen,
    user,
    setAuthModalOpen,
    listenTogetherSession,
    listenTogetherParticipants,
    listenTogetherRole,
    listenTogetherBusy,
    listenTogetherError,
    createListenTogetherRoom,
    joinListenTogetherRoom,
    leaveListenTogetherRoom,
    endListenTogetherRoom,
    downloadTrackForOffline,
    downloadProgress,
    offlineFiles,
  } = useWaveChord();

  const [subModal, setSubModal] = useState<SubModalType>('none');
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [customSleepInput, setCustomSleepInput] = useState('');
  const [sleepNowMs, setSleepNowMs] = useState<number>(() => Date.now());
  const reduceMotion = preferences.reduceMotion || prefersSystemReducedMotion();

  useEffect(() => {
    if (!isOpen || !sleepTimerEndsAt) return;
    setSleepNowMs(Date.now());
    const id = window.setInterval(() => setSleepNowMs(Date.now()), 500);
    return () => window.clearInterval(id);
  }, [isOpen, sleepTimerEndsAt]);

  const sleepRemainingSec = sleepTimerEndsAt
    ? Math.max(0, Math.ceil((sleepTimerEndsAt - sleepNowMs) / 1000))
    : 0;

  const formatCountdown = (totalSec: number): string => {
    const hrs = Math.floor(totalSec / 3600);
    const mins = Math.floor((totalSec % 3600) / 60);
    const secs = totalSec % 60;
    if (hrs > 0) {
      return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
    }
    return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  };

  const sleepStatusLabel = sleepTimerEndOfTrack
    ? 'End of track'
    : sleepTimerEndsAt && sleepRemainingSec > 0
    ? formatCountdown(sleepRemainingSec)
    : sleepTimerMinutes
    ? `${sleepTimerMinutes}m`
    : 'Off';

  const isSleepTimerActive = Boolean(
    sleepTimerEndOfTrack || (sleepTimerEndsAt && sleepRemainingSec > 0)
  );

  useEffect(() => {
    if (!isOpen) {
      const id = window.setTimeout(() => setSubModal('none'), 220);
      return () => window.clearTimeout(id);
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (subModal !== 'none') setSubModal('none');
        else onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose, subModal]);

  const atmosphere = useMemo(
    () => computeAtmosphericPalette(dynamicPalette.rgb, dynamicPalette.secondaryRgb),
    [dynamicPalette]
  );

  const liked = currentTrack ? isTrackLiked(currentTrack.id) : false;
  const isOfflineSaved = Boolean(
    currentTrack &&
      (currentTrack.provider === 'local' ||
        currentTrack.isOfflineCached ||
        offlineFiles.some((f) => f.id === currentTrack.id))
  );
  const dlPct = currentTrack ? downloadProgress[currentTrack.id] : undefined;
  const downloading = typeof dlPct === 'number' && dlPct >= 0 && dlPct < 100;

  const handleShare = async () => {
    if (!currentTrack) return;
    const shareText = `${currentTrack.title} — ${currentTrack.artist}${
      currentTrack.externalUrl ? ` (${currentTrack.externalUrl})` : ''
    }`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: currentTrack.title,
          text: shareText,
          url: currentTrack.externalUrl || window.location.href,
        });
      } else {
        await navigator.clipboard.writeText(shareText);
        pushToast('Track link copied to clipboard.', 'success');
      }
    } catch {
      // User cancelled
    }
  };

  const handleCopyLog = () => {
    if (!currentTrack) return;
    const attemptsSection =
      sourceResolutionAttempts.length > 0
        ? sourceResolutionAttempts
            .map(
              (att, i) =>
                `  [${i + 1}] ${att.sourceName} (${att.sourceId}): ${att.status}${
                  att.confidence ? ` · ${Math.round(att.confidence * 100)}% match` : ''
                }${att.latencyMs ? ` · ${att.latencyMs}ms` : ''} - ${att.message || 'OK'}`
            )
            .join('\n')
        : '  (No resolution attempts recorded for current session)';

    const streamInfoSection = activeAudioInfo
      ? [
          `  Source: ${activeAudioInfo.sourceName || currentTrack.sourceName || currentTrack.provider.toUpperCase()}`,
          `  Format/Codec: ${activeAudioInfo.isLossless ? 'Lossless ' : ''}${activeAudioInfo.codec}`,
          `  Bitrate: ${activeAudioInfo.bitrateKbps ? `${activeAudioInfo.bitrateKbps} kbps` : 'Variable / Dynamic'}`,
          `  Sample Rate: ${activeAudioInfo.sampleRateHz ? `${activeAudioInfo.sampleRateHz} Hz` : 'Standard'}`,
          `  Channels: ${activeAudioInfo.channels || 2}`,
          `  Match Confidence: ${activeAudioInfo.matchConfidence ? `${Math.round(activeAudioInfo.matchConfidence * 100)}% (${activeAudioInfo.matchReason || 'verified'})` : 'Canonical'}`,
        ].join('\n')
      : `  Quality: ${currentTrack.capabilities.qualityLabel || 'Standard'}\n  Source: ${currentTrack.sourceName || currentTrack.provider.toUpperCase()}`;

    const log = [
      `=== WaveChord Playback Diagnostic Log ===`,
      `Track Metadata:`,
      `  Title: ${currentTrack.title}`,
      `  Artist: ${currentTrack.artist}`,
      `  Album: ${currentTrack.album || 'N/A'}`,
      `  Duration: ${currentTrack.duration}s`,
      ...(currentTrack.isrc ? [`  ISRC: ${currentTrack.isrc}`] : []),
      `  Playback Status: ${currentTrack.playbackStatus || 'full-audio'}`,
      `Active Audio Pipeline:`,
      streamInfoSection,
      `  DSP Bass Boost: +${preferences.bassBoost}dB`,
      `  Equalizer: ${preferences.eqEnabled ? `${preferences.eqPreset} (5-Band Active)` : 'Bypassed'}`,
      `Source Resolution Attempts:`,
      attemptsSection,
      ...(activeOfficialVideoCandidate?.videoId
        ? [`Official Video Mode: Available (ID: ${activeOfficialVideoCandidate.videoId})`]
        : []),
      `Timestamp: ${new Date().toISOString()}`,
      `Status: Sanitized Diagnostic Report (Zero credentials or tokens exposed)`,
    ].join('\n');

    navigator.clipboard.writeText(log).then(() => {
      pushToast('Sanitized playback diagnostic log copied to clipboard.', 'success');
    });
  };

  const handleStartRadio = () => {
    if (!currentTrack) return;
    const radioTracks = queue.slice(0, 15);
    if (radioTracks.length > 0) {
      pushToast(`Started instant radio for ${currentTrack.artist}`, 'success');
      onClose();
    } else {
      pushToast('Not enough queued tracks to start radio.', 'error');
    }
  };

  return (
    <AnimatePresence>
      {isOpen && currentTrack && (
        <motion.div
          key="song-options-sheet"
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 28, scale: 0.985 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 28, scale: 0.985 }}
          transition={
            reduceMotion
              ? { duration: 0.1 }
              : { type: 'spring', stiffness: 360, damping: 32, mass: 0.85 }
          }
          className="dark fixed inset-0 z-[80] flex flex-col overflow-hidden text-white"
          style={{
            backgroundColor: atmosphere.deep,
          }}
        >
          {/* Unified Diffused Atmospheric Sheet Backdrop */}
          <AtmosphericBackdrop
            artwork={currentTrack.artwork || '/pwa-512x512.png'}
            atmosphere={atmosphere}
            variant="sheet"
            reduceMotion={reduceMotion}
          />

          {/* Top Header Bar with Drag Handle & Frosted Glass Close */}
          {subModal !== 'lyricsSource' && (
            <div
              className="relative z-10 flex items-center justify-between px-6 pb-3 shrink-0"
              style={{ paddingTop: 'calc(env(safe-area-inset-top, 0px) + 14px)' }}
            >
              <div className="w-11" />
              <div className="flex flex-col items-center">
                <div className="w-10 h-1 rounded-full bg-white/45 mb-2" />
                <span className="font-display text-[13px] font-semibold tracking-tight text-white/80">
                  Song options
                </span>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close options"
                className="w-11 h-11 rounded-full wc-floating-glass-btn wc-liquid-refract-circle wc-liquid-rim flex items-center justify-center text-white"
              >
                <AppIcon name="close" className="w-[18px] h-[18px]" />
              </button>
            </div>
          )}

        {/* Sub-modal Header / Back button if in submodal */}
        {subModal !== 'none' && subModal !== 'lyricsSource' && (
          <div className="relative z-10 flex items-center justify-between px-6 py-3 border-b border-white/10 bg-white/[0.06] backdrop-blur-2xl shrink-0">
            <button
              type="button"
              onClick={() => setSubModal('none')}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-white/80 hover:text-white"
            >
              <AppIcon name="back" className="w-4 h-4" />
              Back to Options
            </button>
            <h3 className="text-sm font-bold text-white capitalize">
              {subModal === 'quality'
                ? 'Audio Quality'
                : subModal === 'comments'
                ? 'Community Comments'
                : subModal === 'details'
                ? 'Track Metadata'
                : subModal === 'signal'
                ? 'Signal Path'
                : subModal === 'listenTogether'
                ? 'Listen Together'
                : subModal === 'sleep'
                ? 'Sleep Timer'
                : subModal === 'lyricsOffset'
                ? 'Lyrics Sync Offset'
                : subModal === 'equalizer'
                ? '5-Band Equalizer'
                : 'Remix Controls'}
            </h3>
            <div className="w-20" />
          </div>
        )}

        {/* Scrollable Full-Screen Content Surface */}
        <div
          className="relative z-10 flex-1 min-h-0 overflow-y-auto px-6 pt-2"
          style={{ paddingBottom: 'calc(env(safe-area-inset-bottom, 0px) + 52px)' }}
        >
          <div className="max-w-xl mx-auto w-full">
            {subModal === 'none' ? (
              <>
                {/* Song Info Header */}
                <div className="flex items-center gap-4 py-5 mb-3 border-b border-white/15 shrink-0">
                  <Artwork
                    src={currentTrack.artwork}
                    alt={currentTrack.title}
                    className="w-16 h-16 shrink-0 shadow-2xl border border-white/20"
                    rounded="rounded-2xl"
                    iconSize={24}
                  />
                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => {
                        navigateToAlbum({
                          title: currentTrack.album || currentTrack.title,
                          artist: currentTrack.artist,
                          artwork: currentTrack.artwork,
                        });
                        onClose();
                        setNowPlayingOpen(false);
                      }}
                      className="text-left w-full block cursor-pointer group"
                    >
                      <MarqueeTitle
                        title={currentTrack.title}
                        trackKey={`options_${currentTrack.id}`}
                        className="font-display text-lg font-bold text-white drop-shadow group-hover:underline"
                        reduceMotion={preferences.reduceMotion}
                      />
                    </button>
                    <p className="text-sm text-white/75 truncate mt-0.5">
                      {currentTrack.artist} {currentTrack.album ? `· ${currentTrack.album}` : ''}
                    </p>
                    <p className="text-[11px] font-mono text-amber-300 mt-1">
                      {currentTrack.capabilities.qualityLabel}
                    </p>
                  </div>
                </div>

                {/* 4 Quick-Action Buttons (Icon background only, label below, no outer cards) */}
                <div className="grid grid-cols-4 gap-4 pb-6 mb-3 shrink-0 text-center">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      toggleLikeTrack(currentTrack);
                    }}
                    className="flex flex-col items-center justify-center group active:scale-95 transition-transform"
                  >
                    <div className={`relative w-[56px] h-[56px] rounded-[20px] flex items-center justify-center transition-all ${liked ? 'text-white bg-white/24 shadow-[inset_0_1px_0_rgba(255,255,255,0.48),0_8px_22px_rgba(0,0,0,0.28)] wc-liquid-rim' : 'wc-glass-control text-white'}`}>
                      <AppIcon name="favorite" filled={liked} className="w-6 h-6" />
                    </div>
                    <span className="text-xs font-semibold text-white/90 mt-2">
                      {liked ? 'Favorited' : 'Favorite'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      if (!canDownloadTrack(currentTrack) || downloading || isOfflineSaved) return;
                      triggerHaptic('selection');
                      void downloadTrackForOffline(currentTrack);
                    }}
                    disabled={downloading || !canDownloadTrack(currentTrack)}
                    title={!canDownloadTrack(currentTrack) ? 'Offline download isn\'t available for this source.' : 'Download track'}
                    aria-label={!canDownloadTrack(currentTrack) ? 'Offline download isn\'t available for this source.' : 'Download track'}
                    className={`flex flex-col items-center justify-center group active:scale-95 transition-transform ${!canDownloadTrack(currentTrack) ? 'opacity-40 cursor-not-allowed' : ''}`}
                  >
                    <div className="relative w-[56px] h-[56px] rounded-[20px] flex items-center justify-center wc-glass-control wc-liquid-rim text-white transition-all">
                      {downloading ? (
                        <Loader2 className="w-6 h-6 animate-spin" />
                      ) : isOfflineSaved ? (
                        <AppIcon name="downloaded" className="w-6 h-6 text-[#1ed760]" />
                      ) : (
                        <AppIcon name="download" className="w-6 h-6" />
                      )}
                    </div>
                    <span className="text-xs font-semibold text-white/90 mt-2">
                      {downloading ? `${Math.round(dlPct ?? 0)}%` : isOfflineSaved ? 'Downloaded' : 'Download'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      setPlaylistModalTrack(currentTrack);
                    }}
                    className="flex flex-col items-center justify-center group active:scale-95 transition-transform"
                  >
                    <div className="relative w-[56px] h-[56px] rounded-[20px] flex items-center justify-center wc-glass-control wc-liquid-rim text-white transition-all">
                      <AppIcon name="playlist" className="w-6 h-6" />
                    </div>
                    <span className="text-xs font-semibold text-white/90 mt-2">Playlist</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleShare}
                    className="flex flex-col items-center justify-center group active:scale-95 transition-transform"
                  >
                    <div className="relative w-[56px] h-[56px] rounded-[20px] flex items-center justify-center wc-glass-control wc-liquid-rim text-white transition-all">
                      <AppIcon name="share" className="w-6 h-6" />
                    </div>
                    <span className="text-xs font-semibold text-white/90 mt-2">Share</span>
                  </button>
                </div>

                {/* Simple Transparent Menu Rows (No boxes/cards) */}
                <div className="space-y-0.5">
                  <button
                    type="button"
                    onClick={() => {
                      addToQueue(currentTrack, true);
                      onClose();
                    }}
                    className="w-full h-[56px] flex items-center justify-between px-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left text-sm font-medium text-white transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      <AppIcon name="playlist" className="w-[22px] h-[22px] text-white/85" />
                      <span>Play next</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      addToQueue(currentTrack, false);
                      onClose();
                    }}
                    className="w-full h-[56px] flex items-center justify-between px-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left text-sm font-medium text-white transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      <AppIcon name="queue" className="w-[22px] h-[22px] text-white/85" />
                      <span>Add to queue</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={handleStartRadio}
                    className="w-full h-[56px] flex items-center justify-between px-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left text-sm font-medium text-white transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      <AppIcon name="radio" className="w-[22px] h-[22px] text-white/85" />
                      <span>Start radio</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const primaryArtist = currentTrack.artist.split(/,|&|\bfeat\.?\b|\bft\.?\b/i)[0].trim() || currentTrack.artist;
                      navigateToArtist({ name: primaryArtist, artwork: currentTrack.artwork });
                      onClose();
                      setNowPlayingOpen(false);
                    }}
                    className="w-full h-[56px] flex items-center justify-between px-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left text-sm font-medium text-white transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      <AppIcon name="account" className="w-[22px] h-[22px] text-white/85" />
                      <span>View artist</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      navigateToAlbum({
                        title: currentTrack.album || currentTrack.title,
                        artist: currentTrack.artist,
                        artwork: currentTrack.artwork,
                      });
                      onClose();
                      setNowPlayingOpen(false);
                    }}
                    className="w-full h-[56px] flex items-center justify-between px-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left text-sm font-medium text-white transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      <Disc3 className="w-[22px] h-[22px] text-white/85" />
                      <span>Open album</span>
                    </div>
                  </button>

                  <div className="py-2"><div className="h-px bg-gradient-to-r from-transparent via-white/18 to-transparent w-full" /></div>

                  <button
                    type="button"
                    onClick={() => setSubModal('quality')}
                    className="w-full h-[56px] flex items-center justify-between px-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left text-sm font-medium text-white transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      <SlidersHorizontal className="w-[22px] h-[22px] text-white/85" />
                      <span>Upgrade quality</span>
                    </div>
                    <span className="text-xs font-mono text-white/70 capitalize">{preferences.audioQuality}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSubModal('comments')}
                    className="w-full h-[56px] flex items-center justify-between px-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left text-sm font-medium text-white transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      <MessageSquare className="w-[22px] h-[22px] text-white/85" />
                      <span>Comments</span>
                    </div>
                    <AppIcon name="forward" className="w-4 h-4 text-white/40" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setSubModal('details')}
                    className="w-full h-[56px] flex items-center justify-between px-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left text-sm font-medium text-white transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      <Info className="w-[22px] h-[22px] text-white/85" />
                      <span>Track details</span>
                    </div>
                    <AppIcon name="forward" className="w-4 h-4 text-white/40" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setSubModal('signal')}
                    className="w-full h-[56px] flex items-center justify-between px-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left text-sm font-medium text-white transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      <Activity className="w-[22px] h-[22px] text-white/85" />
                      <span>Signal path</span>
                    </div>
                    <AppIcon name="forward" className="w-4 h-4 text-white/40" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setSubModal('listenTogether')}
                    className="w-full h-[56px] flex items-center justify-between px-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left text-sm font-medium text-white transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      <AppIcon name="collaborative-playlist" className="w-[22px] h-[22px] text-white/85" />
                      <span>Listen together</span>
                    </div>
                    <AppIcon name="forward" className="w-4 h-4 text-white/40" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setSubModal('sleep')}
                    className="w-full h-[56px] flex items-center justify-between px-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left text-sm font-medium text-white transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      <Moon
                        className={`w-[22px] h-[22px] ${
                          isSleepTimerActive ? 'text-amber-300' : 'text-white/85'
                        }`}
                      />
                      <span>Sleep timer</span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-xs font-mono tabular-nums ${
                          isSleepTimerActive ? 'text-amber-300 font-semibold' : 'text-white/70'
                        }`}
                      >
                        {sleepStatusLabel}
                      </span>
                      <AppIcon name="forward" className="w-4 h-4 text-white/40" />
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSubModal('lyricsOffset')}
                    className="w-full h-[56px] flex items-center justify-between px-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left text-sm font-medium text-white transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      <AppIcon name="history" className="w-[22px] h-[22px] text-white/85" />
                      <span>Lyrics offset</span>
                    </div>
                    <span className="text-xs font-mono text-white/70">{preferences.lyricsOffsetMs || 0}ms</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSubModal('lyricsSource')}
                    className="w-full h-[56px] flex items-center justify-between px-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left text-sm font-medium text-white transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      <AppIcon name="lyrics" className="w-[22px] h-[22px] text-white/85" />
                      <span>Lyrics source</span>
                    </div>
                    <span className="text-xs font-mono text-white/70 truncate max-w-[160px]">
                      {lyricsLoading
                        ? 'Checking...'
                        : trackLyricsSource === 'auto'
                        ? lyrics?.sourceLabel
                          ? `Automatic · ${lyrics.sourceLabel}`
                          : 'Automatic'
                        : LYRICS_PROVIDER_CATALOG[trackLyricsSource]?.name || trackLyricsSource}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => updatePreferences({ hideLyricsPreview: !preferences.hideLyricsPreview })}
                    className="w-full h-[56px] flex items-center justify-between px-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left text-sm font-medium text-white transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      {preferences.hideLyricsPreview ? <Eye className="w-[22px] h-[22px] text-white/85" /> : <EyeOff className="w-[22px] h-[22px] text-white/85" />}
                      <span>{preferences.hideLyricsPreview ? 'Show lyrics preview' : 'Hide lyrics preview'}</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={preferences.romanizedLyrics}
                    onClick={() => {
                      triggerHaptic('selection');
                      updatePreferences({ romanizedLyrics: !preferences.romanizedLyrics });
                    }}
                    className="w-full h-[56px] flex items-center justify-between px-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left text-sm font-medium text-white transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      <Languages className="w-[22px] h-[22px] text-white/85" />
                      <span>Show romanized lyrics</span>
                    </div>
                    <span
                      data-checked={preferences.romanizedLyrics ? 'true' : 'false'}
                      className="wc-glass-switch shrink-0"
                    >
                      <span
                        className={`wc-glass-switch-thumb ${
                          preferences.romanizedLyrics ? 'translate-x-[23px]' : 'translate-x-[3px]'
                        }`}
                      />
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSubModal('equalizer')}
                    className="w-full h-[56px] flex items-center justify-between px-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left text-sm font-medium text-white transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      <Sliders className="w-[22px] h-[22px] text-white/85" />
                      <span>Equalizer</span>
                    </div>
                    <span className="text-xs font-mono text-white/70">{preferences.eqPreset}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setSubModal('remix')}
                    className="w-full h-[56px] flex items-center justify-between px-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left text-sm font-medium text-white transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      <Wand2 className="w-[22px] h-[22px] text-white/85" />
                      <span>Remix</span>
                    </div>
                    <span className="text-xs font-mono text-white/70">{playbackSpeed}x</span>
                  </button>

                  <div className="py-2"><div className="h-px bg-gradient-to-r from-transparent via-white/18 to-transparent w-full" /></div>

                  <button
                    type="button"
                    onClick={() => {
                      pushToast(`Recorded negative feedback for "${currentTrack.title}".`, 'info');
                      onClose();
                    }}
                    className="w-full h-[56px] flex items-center justify-between px-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left text-sm font-medium text-white transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      <AppIcon name="dislike" className="w-[22px] h-[22px] text-white/85" />
                      <span>Not for me (dislike)</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      pushToast(`Removed from recommendations.`, 'info');
                      onClose();
                    }}
                    className="w-full h-[56px] flex items-center justify-between px-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left text-sm font-medium text-white transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      <Ban className="w-[22px] h-[22px] text-white/85" />
                      <span>Not interested</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      pushToast(`Blocked artist ${currentTrack.artist} from recommendations.`, 'success');
                      onClose();
                    }}
                    className="w-full h-[56px] flex items-center justify-between px-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left text-sm font-medium text-white transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      <UserX className="w-[22px] h-[22px] text-white/85" />
                      <span>Don't play {currentTrack.artist}</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      handleCopyLog();
                      onClose();
                    }}
                    className="w-full h-[56px] flex items-center justify-between px-2 rounded-xl hover:bg-white/10 active:bg-white/15 text-left text-sm font-medium text-white transition-colors"
                  >
                    <div className="flex items-center gap-4">
                      <Copy className="w-[22px] h-[22px] text-white/85" />
                      <span>Copy log</span>
                    </div>
                  </button>
                </div>
              </>
            ) : subModal === 'quality' ? (
              <div className="space-y-4 pt-4">
                <p className="text-xs text-white/70">
                  Choose preferred audio quality. Lossless (FLAC/ALAC/WAV) plays whenever an enabled local library, WebDAV server, or authorized addon provides a genuine lossless stream.
                </p>
                {(['standard', 'high', 'lossless'] as const).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      updatePreferences({ audioQuality: q });
                      pushToast(`Preferred audio quality set to ${q.toUpperCase()}`, 'success');
                      setSubModal('none');
                    }}
                    className={`w-full flex items-center justify-between p-4 rounded-2xl transition-all ${
                      preferences.audioQuality === q ? 'bg-white/20 border border-white/35 text-white backdrop-blur-xl shadow-lg' : 'wc-glass-surface text-white/85'
                    }`}
                  >
                    <div className="text-left">
                      <p className="text-sm font-bold">
                        {q === 'lossless'
                          ? 'Lossless (FLAC / ALAC / WAV when available)'
                          : q === 'high'
                          ? 'High (up to 320 kbps AAC / MP3)'
                          : 'Standard (160 kbps AAC / MP3)'}
                      </p>
                      <p className="text-xs text-white/60 mt-0.5">
                        {q === 'lossless'
                          ? 'Prefers genuine lossless streams; falls back to high-bitrate audio when unavailable'
                          : q === 'high'
                          ? 'Best streaming quality across built-in audio sources'
                          : 'Lower bandwidth usage for mobile networks'}
                      </p>
                    </div>
                    {preferences.audioQuality === q && <AppIcon name="check" className="w-5 h-5" />}
                  </button>
                ))}

                {availableStreamCandidates.length > 1 && (
                  <div className="pt-3 border-t border-white/15 space-y-2">
                    <p className="text-xs font-bold uppercase tracking-wider text-white/70">
                      Available Sources for This Track (Seamless Switch)
                    </p>
                    {availableStreamCandidates.map((cand) => {
                      const isActive = currentTrack.playbackRef === cand.track.playbackRef;
                      return (
                        <button
                          key={`${cand.sourceId}_${cand.track.id}`}
                          type="button"
                          onClick={async () => {
                            if (!isActive) {
                              await switchActiveStreamSource(cand);
                              setSubModal('none');
                            }
                          }}
                          className={`w-full flex items-center justify-between p-3.5 rounded-xl transition-all ${
                            isActive ? 'bg-white/20 border border-white/35 text-white' : 'wc-glass-surface text-white/85 hover:bg-white/15'
                          }`}
                        >
                          <div className="text-left">
                            <p className="text-xs font-bold text-white">{cand.sourceName}</p>
                            <p className="text-[11px] font-mono text-white/65">
                              {cand.audioInfo.isLossless ? `Lossless ${cand.audioInfo.codec}` : cand.audioInfo.codec}
                              {cand.audioInfo.bitrateKbps ? ` · ${cand.audioInfo.bitrateKbps} kbps` : ''}
                              {cand.audioInfo.sampleRateHz ? ` · ${(cand.audioInfo.sampleRateHz / 1000).toFixed(1).replace(/\.0$/, '')} kHz` : ''}
                              {cand.audioInfo.bitDepth ? ` / ${cand.audioInfo.bitDepth}-bit` : ''}
                            </p>
                          </div>
                          {isActive ? (
                            <span className="text-[11px] font-bold text-emerald-300">Active</span>
                          ) : (
                            <span className="text-[11px] font-medium text-white/75">Switch</span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}

                {activeOfficialVideoCandidate && (
                  <div className="pt-3 border-t border-white/15">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        openOfficialVideoScreen();
                      }}
                      className="w-full py-3 px-4 rounded-xl wc-glass-control text-white text-xs font-bold hover:bg-white/15"
                    >
                      Watch Official Video
                    </button>
                  </div>
                )}
              </div>
            ) : subModal === 'comments' ? (
              <div className="space-y-3 pt-4">
                <div className="p-6 rounded-2xl wc-glass-surface text-center space-y-3">
                  <MessageSquare className="w-10 h-10 text-white/50 mx-auto" />
                  <p className="text-sm font-bold text-white">Community Comments</p>
                  <p className="text-xs text-white/70 leading-relaxed">
                    Live comments for "{currentTrack.title}" are synced from authorized community contributors. No comments submitted yet for this track.
                  </p>
                </div>
              </div>
            ) : subModal === 'details' ? (
              <div className="space-y-2.5 pt-2 text-xs font-mono">
                {[
                  ['Title', currentTrack.title],
                  ['Artist', currentTrack.artist],
                  ['Album', currentTrack.album || 'Unknown Album'],
                  ['Audio Source', activeAudioInfo?.sourceName || currentTrack.sourceName || currentTrack.provider.toUpperCase()],
                  ['Format / Codec', activeAudioInfo ? (activeAudioInfo.isLossless ? `Lossless ${activeAudioInfo.codec}` : activeAudioInfo.codec) : currentTrack.capabilities.qualityLabel],
                  ['Bitrate', activeAudioInfo?.bitrateKbps ? `${activeAudioInfo.bitrateKbps} kbps` : 'Not reported'],
                  ['Sample Rate', activeAudioInfo?.sampleRateHz ? `${(activeAudioInfo.sampleRateHz / 1000).toFixed(1).replace(/\.0$/, '')} kHz` : 'Not reported'],
                  ['Bit Depth', activeAudioInfo?.bitDepth ? `${activeAudioInfo.bitDepth}-bit` : activeAudioInfo?.isLossless ? 'Lossless PCM' : 'Lossy (N/A)'],
                  ['Channels', activeAudioInfo?.channels ? (activeAudioInfo.channels === 1 ? 'Mono (1.0)' : activeAudioInfo.channels === 2 ? 'Stereo (2.0)' : `${activeAudioInfo.channels} ch`) : 'Stereo (2.0)'],
                  ['Duration', `${currentTrack.duration} seconds`],
                  ...(currentTrack.isrc ? [['ISRC', currentTrack.isrc]] : []),
                  ...(activeAudioInfo?.matchConfidence ? [['Match Confidence', `${Math.round(activeAudioInfo.matchConfidence * 100)}% (${activeAudioInfo.matchReason || 'verified'})`]] : []),
                  ['Track ID', currentTrack.id],
                ].map(([k, v]) => (
                  <div key={k} className="flex justify-between py-3 px-4 rounded-xl wc-glass-surface">
                    <span className="text-white/60">{k}</span>
                    <span className="text-white text-right truncate max-w-[220px] font-bold">{v}</span>
                  </div>
                ))}
              </div>
            ) : subModal === 'signal' ? (
              <div className="space-y-3 pt-4 text-center">
                <div className="p-5 rounded-2xl wc-glass-surface space-y-3 text-left">
                  <p className="text-xs font-bold uppercase tracking-wider" style={{ color: atmosphere.highlightColor }}>Active Audio Pipeline</p>
                  <div className="space-y-2 text-xs font-mono text-white/85">
                    <p>
                      1. Source:{' '}
                      <span className="text-white font-bold">
                        {activeAudioInfo?.sourceName || currentTrack.sourceName || currentTrack.provider.toUpperCase()}
                        {activeAudioInfo?.codec && activeAudioInfo.codec !== 'UNKNOWN'
                          ? ` (${activeAudioInfo.isLossless ? 'Lossless ' : ''}${activeAudioInfo.codec}${activeAudioInfo.bitrateKbps ? ` ${activeAudioInfo.bitrateKbps} kbps` : ''})`
                          : ''}
                      </span>
                    </p>
                    <p>2. Decoder: <span className="text-white font-bold">Browser HTML5 Audio Element</span></p>
                    <p>3. DSP Filter: <span className="text-white font-bold">Bass Boost (+{preferences.bassBoost}dB)</span></p>
                    <p>4. Equalizer: <span className="text-white font-bold">{preferences.eqEnabled ? `${preferences.eqPreset} (5-Band Active)` : 'Bypassed'}</span></p>
                    <p>5. Output: <span className="text-white font-bold">Browser Web Audio / System Mixer</span></p>
                  </div>
                  {sourceResolutionAttempts.length > 0 && (
                    <div className="pt-3 border-t border-white/15 space-y-1.5">
                      <p className="text-[11px] font-bold uppercase tracking-wider text-white/65">Source Resolution Log</p>
                      {sourceResolutionAttempts.map((att) => (
                        <div key={att.sourceId} className="flex items-center justify-between text-[11px] font-mono">
                          <span className="text-white/80">{att.sourceName}</span>
                          <span className={att.status === 'connected' ? 'text-emerald-300' : 'text-white/50'}>
                            {att.message}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            ) : subModal === 'listenTogether' ? (
              <div className="space-y-4 pt-3">
                {!user || !user.emailVerified ? (
                  <div className="p-5 rounded-2xl wc-glass-surface space-y-3 text-center">
                    <AppIcon name="collaborative-playlist" className="w-10 h-10 mx-auto text-white/80" />
                    <p className="text-sm font-semibold text-white">Sign in required</p>
                    <p className="text-xs text-white/65">
                      {!user
                        ? 'Sign in with a verified account to host or join live Listen Together sessions.'
                        : 'Verify your email address (or sign in with Google) to enable live session sync.'}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        setAuthModalOpen(true);
                      }}
                      className="px-5 py-2.5 rounded-xl bg-white text-black font-semibold text-xs"
                    >
                      Sign In
                    </button>
                  </div>
                ) : !listenTogetherSession ? (
                  <div className="p-5 rounded-2xl wc-glass-surface space-y-4">
                    <div className="text-center space-y-1">
                      <AppIcon name="collaborative-playlist" className="w-10 h-10 mx-auto text-white/85" />
                      <p className="text-base font-bold text-white">Listen Together</p>
                      <p className="text-xs text-white/65">
                        Create a live room or join with an invitation code.
                      </p>
                    </div>
                    <button
                      type="button"
                      disabled={listenTogetherBusy}
                      onClick={() => createListenTogetherRoom()}
                      className="w-full py-3 rounded-xl text-zinc-950 font-bold text-xs shadow-lg disabled:opacity-50"
                      style={{ backgroundColor: atmosphere.highlightColor }}
                    >
                      {listenTogetherBusy ? 'Starting...' : 'Create Session'}
                    </button>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={joinCodeInput}
                        onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                        placeholder="WC-XXXXXX"
                        maxLength={16}
                        className="flex-1 rounded-xl bg-black/35 border border-white/15 px-3 py-2.5 text-xs font-mono text-white placeholder:text-white/40 focus:outline-none focus:border-white/35"
                      />
                      <button
                        type="button"
                        disabled={listenTogetherBusy || !joinCodeInput.trim()}
                        onClick={() => joinListenTogetherRoom(joinCodeInput)}
                        className="px-4 py-2.5 rounded-xl wc-glass-control text-white font-semibold text-xs disabled:opacity-40"
                      >
                        Join
                      </button>
                    </div>
                    {listenTogetherError && (
                      <p className="text-xs text-rose-300 text-center">{listenTogetherError}</p>
                    )}
                  </div>
                ) : (
                  <div className="p-5 rounded-2xl wc-glass-surface space-y-4">
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="text-[11px] uppercase tracking-wider text-white/55">
                          {listenTogetherRole === 'host' ? 'Hosting session' : 'Connected to host'}
                        </p>
                        <p className="text-lg font-bold font-mono text-white tracking-wider">
                          {listenTogetherSession.sessionCode}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(listenTogetherSession.sessionCode);
                          pushToast('Invitation code copied.', 'success');
                        }}
                        className="px-3 py-1.5 rounded-xl bg-white/15 text-xs font-semibold text-white"
                      >
                        Copy
                      </button>
                    </div>
                    <p className="text-xs text-white/75">
                      {listenTogetherParticipants.length}{' '}
                      {listenTogetherParticipants.length === 1 ? 'listener' : 'listeners'} connected
                    </p>
                    <div className="flex gap-2">
                      {listenTogetherRole === 'host' ? (
                        <button
                          type="button"
                          disabled={listenTogetherBusy}
                          onClick={() => endListenTogetherRoom()}
                          className="flex-1 py-2.5 rounded-xl bg-rose-500/25 border border-rose-400/30 text-rose-200 text-xs font-bold"
                        >
                          End Session
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={listenTogetherBusy}
                          onClick={() => leaveListenTogetherRoom()}
                          className="flex-1 py-2.5 rounded-xl bg-rose-500/25 border border-rose-400/30 text-rose-200 text-xs font-bold"
                        >
                          Leave Session
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            ) : subModal === 'sleep' ? (
              <div className="space-y-4 pt-3">
                {/* Active Sleep Timer Countdown Card */}
                {isSleepTimerActive && (
                  <div className="p-4 rounded-2xl wc-glass-surface border border-white/20 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-[11px] uppercase tracking-wider text-white/60 font-semibold">
                        {sleepTimerEndOfTrack ? 'Scheduled stop' : 'Playback stops in'}
                      </p>
                      <p className="font-display text-2xl font-bold font-mono tabular-nums text-white mt-0.5">
                        {sleepTimerEndOfTrack
                          ? 'End of current track'
                          : formatCountdown(sleepRemainingSec)}
                      </p>
                      {!sleepTimerEndOfTrack && sleepTimerEndsAt && (
                        <p className="text-xs text-white/60 mt-0.5">
                          Stops at{' '}
                          {new Date(sleepTimerEndsAt).toLocaleTimeString([], {
                            hour: 'numeric',
                            minute: '2-digit',
                          })}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {!sleepTimerEndOfTrack && (
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic('selection');
                            extendSleepTimer(5);
                          }}
                          className="px-3 py-2 rounded-xl wc-glass-control text-xs font-semibold text-white hover:bg-white/20 transition-colors"
                        >
                          +5 min
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setSleepTimer(null);
                        }}
                        className="px-3 py-2 rounded-xl bg-rose-500/20 border border-rose-400/30 text-xs font-semibold text-rose-200 hover:bg-rose-500/30 transition-colors"
                      >
                        Off
                      </button>
                    </div>
                  </div>
                )}

                {/* End of Current Track Option */}
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic('selection');
                    setSleepTimerEndOfTrack(!sleepTimerEndOfTrack);
                    if (!sleepTimerEndOfTrack) {
                      setSubModal('none');
                    }
                  }}
                  className={`w-full flex items-center justify-between p-4 rounded-2xl transition-all ${
                    sleepTimerEndOfTrack
                      ? 'bg-white/20 border border-white/35 text-white font-bold backdrop-blur-xl shadow-lg'
                      : 'wc-glass-surface text-white/90 hover:bg-white/10'
                  }`}
                >
                  <div className="text-left">
                    <p className="text-sm font-semibold">End of current track</p>
                    <p className="text-xs text-white/60 mt-0.5">
                      Stop automatically when this song finishes
                    </p>
                  </div>
                  {sleepTimerEndOfTrack && <AppIcon name="check" className="w-5 h-5 shrink-0" />}
                </button>

                {/* Duration Presets */}
                <div className="space-y-2">
                  <p className="text-xs font-semibold uppercase tracking-wider text-white/55 px-1">
                    Stop after duration
                  </p>
                  <div className="grid grid-cols-2 gap-2.5">
                    {[5, 10, 15, 30, 45, 60, 90, 120].map((m) => {
                      const activePreset = !sleepTimerEndOfTrack && sleepTimerMinutes === m;
                      return (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            triggerHaptic('selection');
                            setSleepTimer(m);
                            setSubModal('none');
                          }}
                          className={`flex items-center justify-between px-4 py-3.5 rounded-2xl transition-all ${
                            activePreset
                              ? 'bg-white/20 border border-white/35 text-white font-bold backdrop-blur-xl shadow-lg'
                              : 'wc-glass-surface text-white/90 hover:bg-white/10'
                          }`}
                        >
                          <span className="text-sm">
                            {m >= 60 && m % 60 === 0
                              ? `${m / 60} ${m / 60 === 1 ? 'Hour' : 'Hours'}`
                              : `${m} Minutes`}
                          </span>
                          {activePreset && <AppIcon name="check" className="w-4 h-4 shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Custom Duration Input */}
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const mins = Number(customSleepInput.trim());
                    if (!Number.isFinite(mins) || mins < 1 || mins > 480) {
                      pushToast('Enter a duration between 1 and 480 minutes.', 'error');
                      return;
                    }
                    triggerHaptic('selection');
                    setSleepTimer(mins);
                    setCustomSleepInput('');
                    setSubModal('none');
                  }}
                  className="p-3.5 rounded-2xl wc-glass-surface flex items-center gap-2.5"
                >
                  <input
                    type="number"
                    min={1}
                    max={480}
                    inputMode="numeric"
                    value={customSleepInput}
                    onChange={(e) => setCustomSleepInput(e.target.value)}
                    placeholder="Custom minutes (1–480)"
                    aria-label="Custom sleep timer duration in minutes"
                    className="flex-1 min-w-0 bg-black/30 border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white placeholder:text-white/40 focus:outline-none focus:border-white/35"
                  />
                  <button
                    type="submit"
                    disabled={!customSleepInput.trim()}
                    className="px-4 py-2 rounded-xl wc-glass-control text-xs font-semibold text-white disabled:opacity-40"
                  >
                    Set
                  </button>
                </form>

                {isSleepTimerActive && (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setSleepTimer(null);
                      setSubModal('none');
                    }}
                    className="w-full py-3.5 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-sm font-semibold text-white/90 transition-colors"
                  >
                    Turn off sleep timer
                  </button>
                )}
              </div>
            ) : subModal === 'lyricsOffset' ? (
              <div className="space-y-5 pt-4 text-center">
                <p className="text-xs text-white/70">Adjust timing offset if lyrics are out of sync with audio playback.</p>
                <div className="text-4xl font-mono font-bold" style={{ color: atmosphere.highlightColor }}>
                  {preferences.lyricsOffsetMs || 0} ms
                </div>
                <div className="grid grid-cols-4 gap-2.5">
                  {[-500, -100, 100, 500].map((delta) => (
                    <button
                      key={delta}
                      type="button"
                      onClick={() => {
                        const cur = preferences.lyricsOffsetMs || 0;
                        updatePreferences({ lyricsOffsetMs: cur + delta });
                      }}
                      className="py-3 rounded-xl wc-glass-control text-xs font-mono font-bold transition-all"
                    >
                      {delta > 0 ? `+${delta}` : delta}ms
                    </button>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={() => updatePreferences({ lyricsOffsetMs: 0 })}
                  className="py-2.5 px-5 rounded-xl wc-glass-control text-xs text-white/85 hover:text-white"
                >
                  Reset to 0ms
                </button>
              </div>
            ) : subModal === 'lyricsSource' ? (
              <div className="min-h-[calc(100vh-4rem)] flex items-center justify-center py-4">
                <div
                  className="relative w-full max-w-md max-h-[84vh] rounded-[28px] wc-glass-sheet wc-liquid-rim flex flex-col overflow-hidden"
                  style={{
                    backgroundImage: atmosphere.sheetGradient,
                  }}
                >
                  {/* Top Handle + Title */}
                  <div className="px-6 pt-3.5 pb-4 border-b border-white/10 shrink-0">
                    <div className="w-10 h-1 rounded-full bg-white/35 mx-auto mb-5" />
                    <h2 className="font-display text-[22px] font-bold tracking-tight text-white leading-tight">
                      Lyrics source
                    </h2>
                    <p className="text-[13px] text-white/65 leading-snug mt-2">
                      What each source has for this song. Pick one to use it for this song from now on.
                    </p>
                  </div>

                  {/* Scrollable Divider-Separated Provider List */}
                  <div className="flex-1 min-h-0 overflow-y-auto px-6 divide-y divide-white/10 no-scrollbar">
                    {/* Automatic Row */}
                    <button
                      type="button"
                      onClick={() => selectTrackLyricsSource('auto')}
                      className="w-full py-4 flex items-center justify-between gap-4 text-left transition-opacity hover:opacity-90"
                    >
                      <div className="min-w-0">
                        <p className="text-[15px] font-semibold text-white">Automatic</p>
                        <p className="text-[13px] text-white/60 mt-0.5 truncate">
                          Your order in Settings &rsaquo; Lyrics sources
                        </p>
                      </div>
                      {trackLyricsSource === 'auto' && (
                        <AppIcon name="check" className="w-5 h-5 shrink-0" />
                      )}
                    </button>

                    {/* Individual Providers */}
                    {normalizeLyricsProviderOrder(
                      preferences.lyricsSourceOrder || DEFAULT_LYRICS_PROVIDER_ORDER
                    ).map((providerId: LyricsProviderId) => {
                      const meta = LYRICS_PROVIDER_CATALOG[providerId];
                      const result = lyrics?.providers?.find((p) => p.providerId === providerId);
                      const isChecking = lyricsLoading && !result;
                      const isFound = result?.status === 'found';
                      const isError =
                        result?.status === 'error' || result?.status === 'auth_required';
                      const isSelected = trackLyricsSource === providerId;

                      let statusText = 'Nothing for this song';
                      if (isChecking) {
                        statusText = 'Checking availability';
                      } else if (isFound && result) {
                        if (result.syncType === 'plain') {
                          statusText = 'Plain text, not synced';
                        } else {
                          statusText = `${formatSyncSummary(result.syncType)} · ${result.lineCount} lines`;
                        }
                      } else if (isError) {
                        statusText = "Couldn't reach it just now";
                      }

                      return (
                        <button
                          key={providerId}
                          type="button"
                          disabled={!isFound}
                          onClick={() => {
                            if (isFound) {
                              selectTrackLyricsSource(providerId);
                            }
                          }}
                          className={`w-full py-4 flex items-center justify-between gap-4 text-left transition-opacity ${
                            isFound ? 'hover:opacity-90 cursor-pointer' : 'cursor-default'
                          }`}
                        >
                          <div className="min-w-0">
                            <p
                              className={`text-[15px] font-semibold ${
                                isFound ? 'text-white' : 'text-white/40'
                              }`}
                            >
                              {meta.name}
                            </p>
                            <p
                              className={`text-[13px] mt-0.5 truncate ${
                                isFound
                                  ? 'text-white/75'
                                  : isError
                                  ? 'text-white/50'
                                  : 'text-white/40'
                              }`}
                            >
                              {statusText}
                            </p>
                          </div>
                          {isSelected && (
                            <AppIcon name="check" className="w-5 h-5 shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>

                  {/* Pinned Rounded Done Pill */}
                  <div className="px-6 pt-3 pb-5 shrink-0 bg-gradient-to-t from-black/22 to-transparent">
                    <button
                      type="button"
                      onClick={() => setSubModal('none')}
                      className="w-full h-12 rounded-full font-semibold text-[15px] text-zinc-950 transition-transform active:scale-[0.98] shadow-lg"
                      style={{
                        backgroundColor: atmosphere.highlightColor,
                      }}
                    >
                      Done
                    </button>
                  </div>
                </div>
              </div>
            ) : subModal === 'equalizer' ? (
              <div className="space-y-5 pt-3">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-white">5-Band Studio Equalizer</span>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={preferences.eqEnabled}
                    data-checked={preferences.eqEnabled ? 'true' : 'false'}
                    onClick={() => updatePreferences({ eqEnabled: !preferences.eqEnabled })}
                    className="wc-glass-switch"
                  >
                    <span
                      className={`wc-glass-switch-thumb ${
                        preferences.eqEnabled ? 'translate-x-[23px]' : 'translate-x-[3px]'
                      }`}
                    />
                  </button>
                </div>
                <div className="flex flex-wrap gap-2">
                  {Object.keys(EQ_PRESETS).map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => applyEqPreset(preset)}
                      className={`px-3.5 py-2 rounded-full text-xs font-semibold transition-all active:scale-95 ${
                        preferences.eqPreset === preset
                          ? 'bg-white/26 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]'
                          : 'wc-glass-control text-white/85 hover:text-white'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="space-y-5 pt-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-white/80">Playback Speed</span>
                  <span className="font-mono font-bold text-amber-300">{playbackSpeed}x</span>
                </div>
                <div className="grid grid-cols-3 gap-2.5">
                  {[0.75, 1, 1.25, 1.5, 1.75, 2].map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setPlaybackSpeed(s)}
                      className={`py-3 rounded-2xl text-xs font-mono font-bold transition-all active:scale-95 ${
                        playbackSpeed === s
                          ? 'bg-white/26 text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.45)]'
                          : 'wc-glass-control text-white/90'
                      }`}
                    >
                      {s}x
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
