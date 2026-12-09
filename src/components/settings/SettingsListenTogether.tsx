import React, { useState } from 'react';
import { Check, Copy, Crown, LogIn, Radio, Share2, Users, WifiOff } from 'lucide-react';
import { useWaveChord } from '../../context/WaveChordContext';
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
    setAuthModalOpen,
    currentTrack,
    isPlaying,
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
  const [copied, setCopied] = useState(false);

  const canSync = Boolean(firebaseAvailable && user && user.emailVerified);

  const handleCopyCode = async () => {
    if (!listenTogetherSession?.sessionCode) return;
    try {
      await navigator.clipboard.writeText(listenTogetherSession.sessionCode);
      setCopied(true);
      pushToast('Invitation code copied.', 'success');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      pushToast('Unable to copy invitation code.', 'error');
    }
  };

  const handleShareCode = async () => {
    if (!listenTogetherSession?.sessionCode) return;
    const text = `Join my WaveChord Listen Together session: ${listenTogetherSession.sessionCode}`;
    try {
      if (navigator.share) {
        await navigator.share({
          title: 'WaveChord Listen Together',
          text,
        });
      } else {
        await handleCopyCode();
      }
    } catch {
      // User cancelled share dialog
    }
  };

  const handleJoinSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteInput.trim() || listenTogetherBusy) return;
    const ok = await joinListenTogetherRoom(inviteInput);
    if (ok) {
      setInviteInput('');
    }
  };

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
                    onChange={(e) => setInviteInput(e.target.value.toUpperCase())}
                    placeholder="WC-XXXXXX"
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
              <div className="px-4 py-4 flex items-center justify-between gap-4">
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
                    aria-label="Copy invitation code"
                    className="h-9 px-3 rounded-xl bg-black/[0.05] hover:bg-black/[0.09] border border-black/[0.08] text-zinc-900 dark:bg-white/[0.07] dark:hover:bg-white/[0.12] dark:border-white/[0.08] text-[12.5px] font-medium dark:text-white flex items-center gap-1.5 transition-colors"
                  >
                    {copied ? <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-[#1ed760]" /> : <Copy className="w-3.5 h-3.5" />}
                    <span>{copied ? 'Copied' : 'Copy'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleShareCode}
                    aria-label="Share invitation code"
                    className="h-9 w-9 rounded-xl bg-black/[0.05] hover:bg-black/[0.09] border border-black/[0.08] text-zinc-900 dark:bg-white/[0.07] dark:hover:bg-white/[0.12] dark:border-white/[0.08] dark:text-white flex items-center justify-center transition-colors"
                  >
                    <Share2 className="w-4 h-4" />
                  </button>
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
              Connected participants ({listenTogetherParticipants.length})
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
    </SettingsPageShell>
  );
};
