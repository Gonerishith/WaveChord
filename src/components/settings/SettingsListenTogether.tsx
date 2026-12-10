import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, Crown, Link2, LogIn, QrCode, Radio, Share2, Users, WifiOff, X } from 'lucide-react';
import { AnimatePresence, motion, useDragControls } from 'motion/react';
import QRCode from 'qrcode';
import { useWaveChord } from '../../context/WaveChordContext';
import { prefersSystemReducedMotion, triggerHaptic } from '../../lib/haptics';
import {
  buildListenTogetherInviteUrl,
  buildListenTogetherShareMessage,
  extractInviteCodeFromInput,
  isSixCharInviteCode,
  MAX_PARTY_PARTICIPANTS,
  type ListenTogetherInspectionResult,
} from '../../lib/listenTogether';
import {
  SettingsGroup,
  SettingsPageShell,
  SettingsRow,
  SettingsSectionTitle,
} from './SettingsPrimitives';

export const SettingsListenTogether: React.FC<{ onBack: () => void }> = ({ onBack }) => {
  const {
    user,
    firebaseAvailable,
    authModalOpen,
    setAuthModalOpen,
    currentTrack,
    isPlaying,
    preferences,
    publicAppOrigin,
    pendingInviteCode,
    setPendingInviteCode,
    joinPartySheetOpen,
    dismissJoinPartySheet,
    requestJoinAfterAuth,
    inspectListenTogetherRoom,
    listenTogetherSession,
    listenTogetherParticipants,
    listenTogetherRole,
    listenTogetherBusy,
    listenTogetherError,
    listenTogetherSyncNote,
    createListenTogetherRoom,
    joinListenTogetherRoom,
    leaveListenTogetherRoom,
    endListenTogetherRoom,
    pushToast,
  } = useWaveChord();

  const [inviteInput, setInviteInput] = useState('');
  const [sheetCode, setSheetCode] = useState(() => pendingInviteCode || '');
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [inspection, setInspection] = useState<ListenTogetherInspectionResult | null>(null);
  const [inspecting, setInspecting] = useState(false);

  const dragControls = useDragControls();
  const reduceMotion = preferences.reduceMotion || prefersSystemReducedMotion();
  const canSync = Boolean(firebaseAvailable && user && user.emailVerified);

  const activeCode = listenTogetherSession?.sessionCode || '';
  const officialInviteUrl = useMemo(() => {
    if (!activeCode) return null;
    return buildListenTogetherInviteUrl(activeCode, publicAppOrigin);
  }, [activeCode, publicAppOrigin]);

  // Keep sheet code synchronized when opened with an invitation deep link
  useEffect(() => {
    if (joinPartySheetOpen && pendingInviteCode !== null) {
      setSheetCode(pendingInviteCode);
    }
  }, [joinPartySheetOpen, pendingInviteCode]);

  // Escape closes Join a party sheet when AuthModal is not open above it
  useEffect(() => {
    if (!joinPartySheetOpen || authModalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        dismissJoinPartySheet();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [joinPartySheetOpen, authModalOpen, dismissJoinPartySheet]);

  // Generate real scannable QR code containing the exact official WaveChord invitation URL
  useEffect(() => {
    let active = true;
    if (!officialInviteUrl) {
      setQrDataUrl(null);
      return;
    }
    QRCode.toDataURL(officialInviteUrl, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: {
        dark: '#09090b',
        light: '#ffffff',
      },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl(null);
      });
    return () => {
      active = false;
    };
  }, [officialInviteUrl]);

  // Live debounced validation of the party code, room availability, expiry, and capacity
  useEffect(() => {
    if (!joinPartySheetOpen) {
      setInspection(null);
      setInspecting(false);
      return;
    }
    const clean = extractInviteCodeFromInput(sheetCode);
    if (!clean || !isSixCharInviteCode(clean)) {
      setInspection(null);
      setInspecting(false);
      return;
    }
    let active = true;
    setInspecting(true);
    const timer = window.setTimeout(() => {
      inspectListenTogetherRoom(clean)
        .then((res) => {
          if (active) setInspection(res);
        })
        .finally(() => {
          if (active) setInspecting(false);
        });
    }, 220);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [joinPartySheetOpen, sheetCode, canSync, inspectListenTogetherRoom]);

  const handleCopyCode = async () => {
    if (!activeCode) return;
    try {
      await navigator.clipboard.writeText(activeCode);
      setCopiedCode(true);
      pushToast('Party code copied.', 'success');
      window.setTimeout(() => setCopiedCode(false), 1800);
    } catch {
      pushToast('Unable to copy party code.', 'error');
    }
  };

  const handleCopyUrl = async () => {
    if (!officialInviteUrl) {
      pushToast('Configure your deployed site URL to generate invitation links.', 'error');
      return;
    }
    try {
      await navigator.clipboard.writeText(officialInviteUrl);
      setCopiedLink(true);
      pushToast('Invitation link copied.', 'success');
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      pushToast('Unable to copy invitation link.', 'error');
    }
  };

  const handleShareLink = async () => {
    if (!activeCode) return;
    if (!officialInviteUrl) {
      pushToast('Official WaveChord URL unavailable on localhost. Set APP_URL to share links.', 'error');
      return;
    }
    const message = buildListenTogetherShareMessage(activeCode, officialInviteUrl);
    if (typeof navigator !== 'undefined' && navigator.share) {
      try {
        await navigator.share({
          title: 'WaveChord Listen Together',
          text: message,
          url: officialInviteUrl,
        });
        return;
      } catch (err: unknown) {
        if (err instanceof DOMException && err.name === 'AbortError') {
          return;
        }
        // Fall through to clipboard fallback if native share is unsupported/blocked
      }
    }
    try {
      await navigator.clipboard.writeText(message);
      setCopiedLink(true);
      pushToast('Invitation message & link copied to clipboard.', 'success');
      window.setTimeout(() => setCopiedLink(false), 1800);
    } catch {
      pushToast('Unable to share or copy invitation link.', 'error');
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = extractInviteCodeFromInput(inviteInput);
    if (!cleaned || listenTogetherBusy) return;
    const ok = await joinListenTogetherRoom(cleaned);
    if (ok) {
      setInviteInput('');
    }
  };

  const handleSheetCodeChange = (raw: string) => {
    const cleaned = raw.includes('http') || raw.includes('join=')
      ? extractInviteCodeFromInput(raw)
      : raw.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 16);
    setSheetCode(cleaned);
    setPendingInviteCode(cleaned);
  };

  const handleSheetJoin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (listenTogetherBusy) return;
    const cleaned = extractInviteCodeFromInput(sheetCode);
    if (!isSixCharInviteCode(cleaned)) {
      pushToast('Enter a valid 6-character party code.', 'error');
      return;
    }
    if (!canSync) {
      requestJoinAfterAuth(cleaned);
      return;
    }
    await joinListenTogetherRoom(cleaned);
  };

  const cleanedSheetCode = extractInviteCodeFromInput(sheetCode);
  const sheetCodeFormatValid = isSixCharInviteCode(cleanedSheetCode);
  const sheetJoinBlockedByValidation = Boolean(
    canSync && sheetCodeFormatValid && !inspecting && inspection && !inspection.valid && !inspection.requiresAuth
  );

  const joinPartySheet =
    typeof document !== 'undefined'
      ? createPortal(
          <AnimatePresence>
            {joinPartySheetOpen && (
              <motion.div
                key="join-party-backdrop"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reduceMotion ? 0.08 : 0.2 }}
                className="fixed inset-0 z-[45] bg-black/35 dark:bg-black/52 backdrop-blur-[6px] flex items-end sm:items-center justify-center sm:p-4"
                onClick={dismissJoinPartySheet}
              >
                <motion.div
                  key="join-party-sheet"
                  role="dialog"
                  aria-modal="true"
                  aria-label="Join a party"
                  initial={reduceMotion ? { opacity: 0 } : { y: '100%' }}
                  animate={reduceMotion ? { opacity: 1 } : { y: 0 }}
                  exit={reduceMotion ? { opacity: 0 } : { y: '100%' }}
                  transition={
                    reduceMotion
                      ? { duration: 0.1 }
                      : { type: 'spring', damping: 33, stiffness: 370, mass: 0.85 }
                  }
                  drag={reduceMotion ? false : 'y'}
                  dragControls={dragControls}
                  dragListener={false}
                  dragConstraints={{ top: 0, bottom: 260 }}
                  dragElastic={{ top: 0.04, bottom: 0.35 }}
                  onDragEnd={(_, info) => {
                    if (info.offset.y > 85 || info.velocity.y > 400) {
                      dismissJoinPartySheet();
                    }
                  }}
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-[440px] rounded-t-[28px] sm:rounded-[28px] wc-glass-dialog wc-liquid-rim overflow-hidden text-zinc-950 dark:text-white"
                >
                  {/* Grab Handle */}
                  <div
                    onPointerDown={(e) => dragControls.start(e)}
                    className="pt-3 pb-1.5 px-5 flex justify-center cursor-grab active:cursor-grabbing touch-none"
                  >
                    <div className="w-10 h-1 rounded-full bg-black/20 dark:bg-white/35" />
                  </div>

                  <form onSubmit={handleSheetJoin} className="px-5 pt-1 pb-7 pb-safe space-y-4">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <h2 className="font-display text-[20px] font-bold tracking-tight text-zinc-950 dark:text-white">
                          Join a party
                        </h2>
                        <p className="mt-0.5 text-[13px] text-zinc-600 dark:text-white/60">
                          Enter the 6-character code to listen in real time on WaveChord.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={dismissJoinPartySheet}
                        aria-label="Close join a party sheet"
                        className="w-9 h-9 rounded-full bg-black/[0.06] dark:bg-white/[0.08] text-zinc-700 dark:text-white/75 hover:text-zinc-950 dark:hover:text-white hover:bg-black/[0.11] dark:hover:bg-white/[0.14] flex items-center justify-center transition-colors shrink-0"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div>
                      <label htmlFor="wc-join-party-code" className="sr-only">
                        Six-character party code
                      </label>
                      <input
                        id="wc-join-party-code"
                        type="text"
                        value={sheetCode}
                        onChange={(e) => handleSheetCodeChange(e.target.value)}
                        onPaste={(e) => {
                          const pasted = e.clipboardData.getData('text');
                          const extracted = extractInviteCodeFromInput(pasted);
                          if (extracted) {
                            e.preventDefault();
                            setSheetCode(extracted);
                            setPendingInviteCode(extracted);
                          }
                        }}
                        placeholder="7K9P2M"
                        maxLength={16}
                        autoComplete="off"
                        autoCapitalize="characters"
                        spellCheck={false}
                        className="w-full rounded-2xl bg-black/[0.045] dark:bg-white/[0.07] border border-black/[0.1] dark:border-white/[0.12] px-4 py-3.5 text-center text-[22px] font-bold font-mono tracking-[0.18em] text-zinc-950 dark:text-white placeholder:text-zinc-400 dark:placeholder:text-white/30 focus:outline-none focus:border-black/30 dark:focus:border-white/35"
                      />
                    </div>

                    {/* Validation & Session Capacity Feedback */}
                    {!firebaseAvailable ? (
                      <p className="text-[12.5px] text-rose-600 dark:text-rose-400 text-center">
                        Cloud session sync is not configured in this build.
                      </p>
                    ) : !canSync ? (
                      <div className="rounded-2xl bg-black/[0.04] dark:bg-white/[0.06] border border-black/[0.07] dark:border-white/[0.08] px-3.5 py-2.5 text-[12.5px] text-zinc-700 dark:text-white/75 text-center">
                        {!user
                          ? 'Sign in when you tap Join to verify this party and enter right after login.'
                          : 'Verify your email address to validate and enter this party.'}
                      </div>
                    ) : inspecting && sheetCodeFormatValid ? (
                      <p className="text-[12.5px] text-zinc-500 dark:text-white/55 text-center">
                        Checking party availability…
                      </p>
                    ) : inspection?.valid ? (
                      <div className="rounded-2xl bg-emerald-500/[0.08] border border-emerald-500/20 px-3.5 py-2.5 flex items-center justify-between gap-2 text-[12.5px]">
                        <span className="font-medium text-emerald-700 dark:text-emerald-300 truncate">
                          Hosted by {inspection.hostName}
                        </span>
                        <span className="font-mono text-emerald-700/85 dark:text-emerald-300/90 shrink-0">
                          {inspection.participantCount ?? 1}/{inspection.maxParticipants} listeners
                        </span>
                      </div>
                    ) : (inspection?.error || listenTogetherError) ? (
                      <p className="text-[12.5px] text-rose-600 dark:text-rose-400 text-center">
                        {inspection?.error || listenTogetherError}
                      </p>
                    ) : sheetCode.trim().length > 0 && !sheetCodeFormatValid ? (
                      <p className="text-[12.5px] text-zinc-500 dark:text-white/55 text-center">
                        Enter a 6-character party code (for example 7K9P2M).
                      </p>
                    ) : null}

                    <div className="flex items-center gap-2.5 pt-1">
                      <button
                        type="button"
                        onClick={dismissJoinPartySheet}
                        className="flex-1 h-11 rounded-2xl bg-black/[0.06] hover:bg-black/[0.1] dark:bg-white/[0.08] dark:hover:bg-white/[0.13] text-[14px] font-semibold text-zinc-800 dark:text-white transition-colors"
                      >
                        Cancel
                      </button>
                      <button
                        type="submit"
                        disabled={
                          !firebaseAvailable ||
                          listenTogetherBusy ||
                          !sheetCodeFormatValid ||
                          sheetJoinBlockedByValidation
                        }
                        className="flex-[1.35] h-11 rounded-2xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 text-[14px] font-semibold transition-colors disabled:opacity-40"
                      >
                        {listenTogetherBusy
                          ? 'Joining…'
                          : !canSync
                          ? 'Sign in & Join'
                          : 'Join'}
                      </button>
                    </div>
                  </form>
                </motion.div>
              </motion.div>
            )}
          </AnimatePresence>,
          document.body
        )
      : null;

  return (
    <SettingsPageShell
      title="Listen Together"
      subtitle="Synchronize playback in real time with other listeners."
      onBack={onBack}
    >
      {!firebaseAvailable ? (
        <SettingsGroup>
          <SettingsRow
            icon={<WifiOff className="w-5 h-5" />}
            title="Cloud sync unavailable"
            subtitle="Configure Firebase to host or join live Listen Together sessions."
          />
        </SettingsGroup>
      ) : !canSync ? (
        <>
          <SettingsGroup>
            <SettingsRow
              icon={<LogIn className="w-5 h-5" />}
              title={!user ? 'Sign in required' : 'Verify your email address'}
              subtitle={
                !user
                  ? 'Sign in with Google or a verified email account to create or join a live session.'
                  : 'Verify your email address or sign in with Google to enable synchronized sessions.'
              }
              onClick={() => setAuthModalOpen(true)}
              showChevron
            />
          </SettingsGroup>
        </>
      ) : !listenTogetherSession ? (
        <>
          <div>
            <SettingsSectionTitle>Start a session</SettingsSectionTitle>
            <SettingsGroup>
              <SettingsRow
                icon={<Radio className="w-5 h-5 text-emerald-600 dark:text-[#1ed760]" />}
                title={listenTogetherBusy ? 'Creating session...' : 'Create session'}
                subtitle={
                  currentTrack
                    ? `Starts with "${currentTrack.title}"`
                    : 'Generate a code others can join'
                }
                onClick={createListenTogetherRoom}
                showChevron
                disabled={listenTogetherBusy}
              />
            </SettingsGroup>
          </div>

          <div>
            <SettingsSectionTitle>Join via invitation code</SettingsSectionTitle>
            <form onSubmit={handleJoinSubmit}>
              <SettingsGroup>
                <div className="p-3.5 flex items-center gap-2.5">
                  <input
                    type="text"
                    value={inviteInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setInviteInput(
                        val.includes('http') || val.includes('join=')
                          ? extractInviteCodeFromInput(val)
                          : val.toUpperCase()
                      );
                    }}
                    placeholder="7K9P2M"
                    maxLength={16}
                    aria-label="Invitation code"
                    className="flex-1 bg-white dark:bg-black/50 border border-black/[0.1] dark:border-white/[0.08] rounded-xl px-3.5 py-2.5 text-[14px] font-mono tracking-wider text-zinc-950 dark:text-white placeholder:text-zinc-500 focus:outline-none focus:border-black/30 dark:focus:border-white/25"
                  />
                  <button
                    type="submit"
                    disabled={listenTogetherBusy || !inviteInput.trim()}
                    className="px-4 py-2.5 rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 text-[13px] font-semibold transition-colors disabled:opacity-40"
                  >
                    Join
                  </button>
                </div>
              </SettingsGroup>
            </form>
            {listenTogetherError && (
              <p className="mt-2 px-1 text-[12.5px] text-rose-600 dark:text-rose-400">{listenTogetherError}</p>
            )}
          </div>
        </>
      ) : (
        <>
          <div>
            <SettingsSectionTitle>Active session</SettingsSectionTitle>
            <SettingsGroup>
              <div className="px-4 py-4 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className="inline-block w-2 h-2 rounded-full bg-[#1ed760]" />
                    <span className="text-[12px] font-medium text-zinc-600 dark:text-zinc-400">
                      {listenTogetherRole === 'host'
                        ? 'Hosting live session'
                        : `Connected to ${listenTogetherSession.hostName}`}
                    </span>
                  </div>
                  <p className="mt-1 text-[22px] font-bold font-mono tracking-[0.08em] text-zinc-950 dark:text-white">
                    {listenTogetherSession.sessionCode}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleCopyCode}
                    aria-label="Copy party code"
                    className="h-9 px-3 rounded-xl bg-black/[0.05] hover:bg-black/[0.09] border border-black/[0.08] text-zinc-900 dark:bg-white/[0.07] dark:hover:bg-white/[0.12] dark:border-white/[0.08] text-[12.5px] font-medium dark:text-white flex items-center gap-1.5 transition-colors"
                  >
                    {copiedCode ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1ed760]" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    <span>{copiedCode ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleShareLink}
                    aria-label="Share link"
                    className="h-9 px-3 rounded-xl bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-white dark:text-black dark:hover:bg-zinc-200 text-[12.5px] font-semibold flex items-center gap-1.5 transition-colors"
                  >
                    <Share2 className="w-3.5 h-3.5" />
                    <span>Share link</span>
                  </button>
                </div>
              </div>

              {/* Scannable QR Code & Official WaveChord Invitation URL */}
              <div className="px-4 py-3.5 flex items-center gap-4">
                <div className="w-[104px] h-[104px] rounded-2xl bg-white p-2 border border-black/[0.08] shadow-sm flex items-center justify-center shrink-0">
                  {qrDataUrl ? (
                    <img
                      src={qrDataUrl}
                      alt={`QR code for WaveChord listening party ${listenTogetherSession.sessionCode}`}
                      className="w-full h-full object-contain block"
                    />
                  ) : (
                    <QrCode className="w-8 h-8 text-zinc-400" />
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="text-[13.5px] font-semibold text-zinc-950 dark:text-white leading-snug">
                    Scan QR to join party
                  </p>
                  <p className="text-[12px] text-zinc-600 dark:text-zinc-400 leading-snug">
                    {officialInviteUrl
                      ? 'Opens WaveChord directly with this party code ready to join.'
                      : 'Configure PUBLIC_APP_URL or APP_URL to generate public invitation links.'}
                  </p>
                  {officialInviteUrl && (
                    <button
                      type="button"
                      onClick={handleCopyUrl}
                      className="max-w-full inline-flex items-center gap-1.5 text-[11.5px] font-mono text-zinc-700 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-white transition-colors"
                      title={officialInviteUrl}
                    >
                      {copiedLink ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1ed760] shrink-0" />
                      ) : (
                        <Link2 className="w-3.5 h-3.5 shrink-0" />
                      )}
                      <span className="truncate">{officialInviteUrl.replace(/^https?:\/\//i, '')}</span>
                    </button>
                  )}
                </div>
              </div>

              {listenTogetherSession.playback ? (
                <div className="px-4 py-3.5 flex items-center gap-3">
                  {listenTogetherSession.playback.artwork ? (
                    <img
                      src={listenTogetherSession.playback.artwork}
                      alt={listenTogetherSession.playback.title}
                      className="w-11 h-11 rounded-lg object-cover bg-zinc-200 dark:bg-zinc-800 shrink-0"
                    />
                  ) : (
                    <div className="w-11 h-11 rounded-lg bg-zinc-200 dark:bg-zinc-800 flex items-center justify-center shrink-0">
                      <Radio className="w-4 h-4 text-zinc-500 dark:text-zinc-400" />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-[14px] font-medium text-zinc-950 dark:text-white truncate">
                      {listenTogetherSession.playback.title}
                    </p>
                    <p className="text-[12.5px] text-zinc-600 dark:text-zinc-400 truncate">
                      {listenTogetherSession.playback.artist}
                    </p>
                  </div>
                  <span className="text-[12px] font-medium text-zinc-600 dark:text-zinc-400 shrink-0">
                    {(listenTogetherRole === 'host' ? isPlaying : listenTogetherSession.playback.isPlaying)
                      ? 'Playing'
                      : 'Paused'}
                  </span>
                </div>
              ) : (
                <SettingsRow
                  title="Waiting for playback"
                  subtitle={
                    listenTogetherRole === 'host'
                      ? 'Play any track to synchronize with guests.'
                      : 'Host has not started a track yet.'
                  }
                />
              )}
            </SettingsGroup>
            {listenTogetherSyncNote && (
              <p className="mt-2 px-1 text-[12.5px] text-amber-700 dark:text-amber-300">{listenTogetherSyncNote}</p>
            )}
            {listenTogetherError && (
              <p className="mt-2 px-1 text-[12.5px] text-rose-600 dark:text-rose-400">{listenTogetherError}</p>
            )}
          </div>

          <div>
            <SettingsSectionTitle>
              Connected participants ({listenTogetherParticipants.length}/{MAX_PARTY_PARTICIPANTS})
            </SettingsSectionTitle>
            <SettingsGroup>
              {listenTogetherParticipants.length === 0 ? (
                <SettingsRow
                  icon={<Users className="w-5 h-5" />}
                  title="Connecting participants..."
                />
              ) : (
                listenTogetherParticipants.map((p) => {
                  const isMe = user?.uid === p.participantId;
                  return (
                    <div key={p.participantId} className="px-4 py-3 flex items-center gap-3">
                      {p.photoURL ? (
                        <img
                          src={p.photoURL}
                          alt={p.displayName}
                          referrerPolicy="no-referrer"
                          className="w-8 h-8 rounded-full object-cover bg-zinc-200 dark:bg-zinc-800 shrink-0"
                        />
                      ) : (
                        <div className="w-8 h-8 rounded-full bg-zinc-200 dark:bg-zinc-800 border border-black/[0.08] dark:border-white/[0.08] flex items-center justify-center text-[12px] font-semibold text-zinc-800 dark:text-zinc-200 shrink-0">
                          {p.displayName.slice(0, 1).toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="text-[14px] font-medium text-zinc-950 dark:text-zinc-100 truncate">
                          {p.displayName}
                          {isMe ? ' (You)' : ''}
                        </p>
                      </div>
                      {p.isHost && (
                        <span className="inline-flex items-center gap-1 text-[11.5px] font-medium text-emerald-600 dark:text-[#1ed760] shrink-0">
                          <Crown className="w-3.5 h-3.5" />
                          <span>Host</span>
                        </span>
                      )}
                    </div>
                  );
                })
              )}
            </SettingsGroup>
          </div>

          <SettingsGroup>
            {listenTogetherRole === 'host' ? (
              <SettingsRow
                title={listenTogetherBusy ? 'Ending session...' : 'End session'}
                subtitle="Disconnects all listeners and closes the invitation code"
                onClick={endListenTogetherRoom}
                destructive
                disabled={listenTogetherBusy}
              />
            ) : (
              <SettingsRow
                title="Leave session"
                subtitle="Stop syncing playback with this room"
                onClick={leaveListenTogetherRoom}
                destructive
                disabled={listenTogetherBusy}
              />
            )}
          </SettingsGroup>
        </>
      )}
      {joinPartySheet}
    </SettingsPageShell>
  );
};
