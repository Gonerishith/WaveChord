import type { Playlist, Track } from '../types/music';
import { normalizeVerifiedUid } from './db';
import { MAX_IMPORT_SONGS, type ParsedImportSong } from './importListParser';

export const IMPORT_BATCH_SIZE = 3;
export const IMPORT_BATCH_DELAY_MS = 400;

export type ImportJobStatus =
  | 'idle'
  | 'running'
  | 'completed'
  | 'cancelled'
  | 'error'
  | 'paused_resumable';

export interface ImportJobUnmatchedEntry {
  trackId: string;
  title: string;
  artist: string;
  album?: string;
  duration?: number;
  reason?: string;
}

export interface ImportJobState {
  jobId: string;
  ownerUid: string;
  mode: 'new' | 'retry';
  targetPlaylistId?: string;
  playlistName: string;
  sourceType: 'csv' | 'list';
  status: ImportJobStatus;
  totalCount: number;
  processedCount: number;
  matchedCount: number;
  unmatchedCount: number;
  currentBatchLabel?: string;
  unmatchedSongs: ImportJobUnmatchedEntry[];
  errorMessage?: string;
  startedAt: number;
  updatedAt: number;
}

interface MatchBatchItemResponse {
  matched: boolean;
  matchedVideoId?: string;
  artwork?: string;
  matchedDuration?: number;
  musicVideoType?: string;
  matchedTitle?: string;
  matchedArtist?: string;
  reason?: string;
}

interface PersistedJobPayload {
  state: ImportJobState;
  songs: ParsedImportSong[];
  builtTracks: Track[];
  nextIndex: number;
  basePlaylist?: Playlist;
  retryTrackIds?: string[];
}

export interface ImportRuntimeHooks {
  getAuthHeaders: () => Promise<Record<string, string>>;
  onSaveImportedPlaylist: (playlist: Playlist, ownerUid: string) => Promise<void>;
  onToast?: (message: string, tone?: 'info' | 'success' | 'error') => void;
}

const JOB_STORAGE_PREFIX = 'wc_import_job_v1_';

let runtimeHooks: ImportRuntimeHooks | null = null;
let activeOwnerUid: string | null = null;
const jobsByUid = new Map<string, PersistedJobPayload>();
const controllersByUid = new Map<string, AbortController>();
const listeners = new Set<() => void>();

function getStorageKey(uid: string): string {
  return `${JOB_STORAGE_PREFIX}${uid}`;
}

function notifyListeners(): void {
  for (const listener of listeners) {
    try {
      listener();
    } catch {
      // Ignore subscriber errors
    }
  }
}

function persistJobToLocal(uid: string, payload: PersistedJobPayload | null): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  const key = getStorageKey(uid);
  try {
    if (!payload) {
      window.localStorage.removeItem(key);
      return;
    }
    window.localStorage.setItem(key, JSON.stringify(payload));
  } catch {
    // Ignore storage quota errors
  }
}

function loadJobFromLocal(uid: string): PersistedJobPayload | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    const raw = window.localStorage.getItem(getStorageKey(uid));
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PersistedJobPayload;
    if (!parsed || !parsed.state || parsed.state.ownerUid !== uid) return null;
    // If a persisted job says "running" after reload, mark it resumable cleanly
    if (parsed.state.status === 'running') {
      parsed.state = {
        ...parsed.state,
        status: 'paused_resumable',
        updatedAt: Date.now(),
      };
    }
    return parsed;
  } catch {
    return null;
  }
}

function delayWithSignal(ms: number, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      window.clearTimeout(timer);
      resolve();
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}

function normalizeMusicVideoType(
  raw?: string
): Track['musicVideoType'] | undefined {
  if (
    raw === 'ATV' ||
    raw === 'OMV' ||
    raw === 'UGC' ||
    raw === 'PRIVATELY_OWNED' ||
    raw === 'PODCAST_EPISODE' ||
    raw === 'UNKNOWN'
  ) {
    return raw;
  }
  return undefined;
}

/**
 * Constructs a WaveChord Track from an imported CSV/list item and its strict YouTube Music match.
 * Preserves the imported track's own identity (id, title, artist, album) and stores the matched
 * YouTube videoId in `matchedVideoId` separately.
 */
export function buildImportedTrack(
  song: ParsedImportSong,
  match: MatchBatchItemResponse,
  trackId: string
): Track {
  const validMatchedId =
    match.matched &&
    typeof match.matchedVideoId === 'string' &&
    /^[a-zA-Z0-9_-]{11}$/.test(match.matchedVideoId.trim())
      ? match.matchedVideoId.trim()
      : undefined;

  if (validMatchedId) {
    return {
      id: trackId,
      provider: 'youtube',
      title: song.title,
      artist: song.artist,
      album: song.album || 'Imported',
      artwork: match.artwork || '',
      duration:
        typeof song.duration === 'number' && song.duration > 0
          ? song.duration
          : typeof match.matchedDuration === 'number' && match.matchedDuration > 0
          ? match.matchedDuration
          : 0,
      playbackRef: validMatchedId,
      matchedVideoId: validMatchedId,
      importStatus: 'matched',
      importOriginalDuration: song.duration,
      externalUrl: `https://music.youtube.com/watch?v=${validMatchedId}`,
      playbackStatus: 'official-video',
      musicVideoType: normalizeMusicVideoType(match.musicVideoType) || 'ATV',
      musicVerified: true,
      capabilities: {
        audioOnly: false,
        requiresVisibleVideo: false,
        supportsEqualizer: true,
        supportsVisualizer: true,
        supportsCrossfade: true,
        supportsPlaybackSpeed: true,
        supportsOfflineDownload: false,
        isPreviewOnly: false,
        qualityLabel: 'YouTube Music',
      },
    };
  }

  return {
    id: trackId,
    provider: 'youtube',
    title: song.title,
    artist: song.artist,
    album: song.album || 'Imported',
    artwork: '',
    duration: typeof song.duration === 'number' && song.duration > 0 ? song.duration : 0,
    playbackRef: '',
    matchedVideoId: undefined,
    importStatus: 'not_found',
    importOriginalDuration: song.duration,
    playbackStatus: 'unavailable',
    capabilities: {
      audioOnly: false,
      requiresVisibleVideo: false,
      supportsEqualizer: false,
      supportsVisualizer: false,
      supportsCrossfade: false,
      supportsPlaybackSpeed: false,
      supportsOfflineDownload: false,
      isPreviewOnly: false,
      qualityLabel: 'Not found',
    },
  };
}

export function registerImportRuntimeHooks(hooks: ImportRuntimeHooks | null): void {
  runtimeHooks = hooks;
}

export function subscribeImportJobs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/**
 * Isolates active jobs strictly to the current verified Firebase UID.
 * Aborts any running job belonging to another account on sign-out or account switch.
 */
export function handleImportAccountSwitch(nextUidRaw: string | null | undefined): void {
  const nextUid = normalizeVerifiedUid(nextUidRaw);
  if (activeOwnerUid === nextUid) return;

  for (const [uid, controller] of controllersByUid.entries()) {
    if (uid !== nextUid) {
      controller.abort();
      controllersByUid.delete(uid);
      const existing = jobsByUid.get(uid);
      if (existing && existing.state.status === 'running') {
        existing.state = {
          ...existing.state,
          status: 'paused_resumable',
          updatedAt: Date.now(),
        };
        persistJobToLocal(uid, existing);
      }
    }
  }

  activeOwnerUid = nextUid;
  if (nextUid && !jobsByUid.has(nextUid)) {
    const restored = loadJobFromLocal(nextUid);
    if (restored) {
      jobsByUid.set(nextUid, restored);
    }
  }
  notifyListeners();
}

export function getImportJobSnapshot(uidRaw: string | null | undefined): ImportJobState | null {
  const uid = normalizeVerifiedUid(uidRaw);
  if (!uid) return null;
  let payload = jobsByUid.get(uid);
  if (!payload) {
    const restored = loadJobFromLocal(uid);
    if (restored) {
      jobsByUid.set(uid, restored);
      payload = restored;
    }
  }
  return payload ? { ...payload.state, unmatchedSongs: [...payload.state.unmatchedSongs] } : null;
}

export function clearImportJobState(uidRaw: string | null | undefined): void {
  const uid = normalizeVerifiedUid(uidRaw);
  if (!uid) return;
  const ctrl = controllersByUid.get(uid);
  if (ctrl) {
    ctrl.abort();
    controllersByUid.delete(uid);
  }
  jobsByUid.delete(uid);
  persistJobToLocal(uid, null);
  notifyListeners();
}

export function cancelImportJob(uidRaw: string | null | undefined): void {
  const uid = normalizeVerifiedUid(uidRaw);
  if (!uid) return;
  const ctrl = controllersByUid.get(uid);
  if (ctrl) {
    ctrl.abort();
    controllersByUid.delete(uid);
  }
  const existing = jobsByUid.get(uid);
  if (existing) {
    existing.state = {
      ...existing.state,
      status: 'cancelled',
      currentBatchLabel: undefined,
      updatedAt: Date.now(),
    };
    persistJobToLocal(uid, null);
    notifyListeners();
  }
  runtimeHooks?.onToast?.('Import cancelled.', 'info');
}

async function fetchBatchMatches(
  batch: ParsedImportSong[],
  signal: AbortSignal
): Promise<MatchBatchItemResponse[]> {
  if (!runtimeHooks) {
    throw new Error('Import runtime is not initialized.');
  }

  const requestBody = {
    tracks: batch.map((song) => ({
      title: song.title,
      artist: song.artist,
      ...(song.album ? { album: song.album } : {}),
      ...(typeof song.duration === 'number' && song.duration > 0 ? { duration: song.duration } : {}),
    })),
  };

  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }

    const headers = await runtimeHooks.getAuthHeaders();
    const res = await fetch('/api/import/match-batch', {
      method: 'POST',
      headers,
      body: JSON.stringify(requestBody),
      signal,
    });

    if (res.status === 429) {
      const retryHeader = Number(res.headers.get('retry-after') || '0');
      let retrySec = Number.isFinite(retryHeader) && retryHeader > 0 ? retryHeader : 5;
      try {
        const body = (await res.json()) as { retryAfterSeconds?: number };
        if (typeof body?.retryAfterSeconds === 'number' && body.retryAfterSeconds > 0) {
          retrySec = body.retryAfterSeconds;
        }
      } catch {
        // Use default backoff
      }
      await delayWithSignal(Math.min(15000, retrySec * 1000), signal);
      continue;
    }

    if (res.status === 401) {
      throw new Error('Please sign in with your WaveChord account to import songs.');
    }

    if (!res.ok) {
      let msg = 'Unable to match songs against YouTube Music.';
      try {
        const errBody = (await res.json()) as { error?: string };
        if (errBody?.error) msg = errBody.error;
      } catch {
        // Fallback generic message
      }
      throw new Error(msg);
    }

    const data = (await res.json()) as { results?: MatchBatchItemResponse[] };
    if (!Array.isArray(data?.results)) {
      throw new Error('Unexpected response from YouTube Music matcher.');
    }
    return data.results;
  }

  throw new Error('Rate limit exceeded while matching songs. Please try again shortly.');
}

async function runImportJobLoop(uid: string): Promise<void> {
  const payload = jobsByUid.get(uid);
  if (!payload) return;

  const existingCtrl = controllersByUid.get(uid);
  if (existingCtrl) {
    existingCtrl.abort();
  }
  const controller = new AbortController();
  controllersByUid.set(uid, controller);

  payload.state = {
    ...payload.state,
    status: 'running',
    errorMessage: undefined,
    updatedAt: Date.now(),
  };
  persistJobToLocal(uid, payload);
  notifyListeners();

  try {
    while (payload.nextIndex < payload.songs.length) {
      if (controller.signal.aborted || activeOwnerUid !== uid) {
        return;
      }

      const start = payload.nextIndex;
      const end = Math.min(payload.songs.length, start + IMPORT_BATCH_SIZE);
      const batch = payload.songs.slice(start, end);

      payload.state = {
        ...payload.state,
        currentBatchLabel: batch[0] ? `${batch[0].title} — ${batch[0].artist}` : undefined,
        updatedAt: Date.now(),
      };
      notifyListeners();

      const results = await fetchBatchMatches(batch, controller.signal);

      if (controller.signal.aborted || activeOwnerUid !== uid) {
        return;
      }

      for (let i = 0; i < batch.length; i += 1) {
        const globalIdx = start + i;
        const song = batch[i];
        const match = results[i] || { matched: false, reason: 'no_result' };

        if (payload.state.mode === 'retry' && payload.retryTrackIds) {
          const trackId = payload.retryTrackIds[globalIdx];
          const rebuilt = buildImportedTrack(song, match, trackId);
          payload.builtTracks[globalIdx] = rebuilt;
          if (rebuilt.importStatus === 'matched') {
            payload.state.matchedCount += 1;
          } else {
            payload.state.unmatchedCount += 1;
            payload.state.unmatchedSongs.push({
              trackId,
              title: song.title,
              artist: song.artist,
              album: song.album,
              duration: song.duration,
              reason: match.reason,
            });
          }
        } else {
          const trackId = `imp_${payload.state.jobId}_${globalIdx}`;
          const built = buildImportedTrack(song, match, trackId);
          payload.builtTracks.push(built);
          if (built.importStatus === 'matched') {
            payload.state.matchedCount += 1;
          } else {
            payload.state.unmatchedCount += 1;
            payload.state.unmatchedSongs.push({
              trackId,
              title: song.title,
              artist: song.artist,
              album: song.album,
              duration: song.duration,
              reason: match.reason,
            });
          }
        }
      }

      payload.nextIndex = end;
      payload.state = {
        ...payload.state,
        processedCount: payload.nextIndex,
        updatedAt: Date.now(),
      };
      persistJobToLocal(uid, payload);
      notifyListeners();

      if (payload.nextIndex < payload.songs.length) {
        await delayWithSignal(IMPORT_BATCH_DELAY_MS, controller.signal);
      }
    }

    if (controller.signal.aborted || activeOwnerUid !== uid) {
      return;
    }

    const now = Date.now();
    let finalPlaylist: Playlist;

    if (payload.state.mode === 'retry' && payload.basePlaylist) {
      const updatedMap = new Map<string, Track>();
      for (const t of payload.builtTracks) {
        if (t) updatedMap.set(t.id, t);
      }
      const mergedTracks = payload.basePlaylist.tracks.map((orig) => {
        const retried = updatedMap.get(orig.id);
        return retried || orig;
      });

      const totalMatched = mergedTracks.filter((t) => t.importStatus !== 'not_found' && Boolean(t.matchedVideoId || t.videoId)).length;
      const totalUnmatched = mergedTracks.length - totalMatched;
      const firstArtwork =
        payload.basePlaylist.artwork ||
        mergedTracks.find((t) => Boolean(t.artwork))?.artwork;

      finalPlaylist = {
        ...payload.basePlaylist,
        tracks: mergedTracks,
        trackCount: mergedTracks.length,
        artwork: firstArtwork,
        updatedAt: now,
        ownerUid: uid,
        importMeta: {
          sourceType: payload.basePlaylist.importMeta?.sourceType || payload.state.sourceType,
          totalCount: mergedTracks.length,
          matchedCount: totalMatched,
          unmatchedCount: totalUnmatched,
          importedAt: payload.basePlaylist.importMeta?.importedAt || now,
        },
      };

      payload.state.matchedCount = totalMatched;
      payload.state.unmatchedCount = totalUnmatched;
      payload.state.unmatchedSongs = mergedTracks
        .filter((t) => t.importStatus === 'not_found')
        .map((t) => ({
          trackId: t.id,
          title: t.title,
          artist: t.artist,
          album: t.album !== 'Imported' ? t.album : undefined,
          duration: t.importOriginalDuration || (t.duration > 0 ? t.duration : undefined),
        }));
    } else {
      const firstArtwork = payload.builtTracks.find((t) => Boolean(t.artwork))?.artwork;
      const playlistId = `pl_imp_${now}_${Math.random().toString(36).slice(2, 7)}`;
      finalPlaylist = {
        id: playlistId,
        name: payload.state.playlistName.trim().slice(0, 120) || 'Imported Playlist',
        description: `Imported ${payload.state.sourceType === 'csv' ? 'from CSV' : 'from list'} · ${payload.state.matchedCount} matched, ${payload.state.unmatchedCount} not found`,
        artwork: firstArtwork,
        tracks: payload.builtTracks,
        trackCount: payload.builtTracks.length,
        createdAt: now,
        updatedAt: now,
        source: 'imported',
        ownerUid: uid,
        importMeta: {
          sourceType: payload.state.sourceType,
          totalCount: payload.builtTracks.length,
          matchedCount: payload.state.matchedCount,
          unmatchedCount: payload.state.unmatchedCount,
          importedAt: now,
        },
      };
      payload.state.targetPlaylistId = playlistId;
    }

    if (runtimeHooks) {
      await runtimeHooks.onSaveImportedPlaylist(finalPlaylist, uid);
    }

    payload.state = {
      ...payload.state,
      status: 'completed',
      targetPlaylistId: finalPlaylist.id,
      currentBatchLabel: undefined,
      updatedAt: Date.now(),
    };
    persistJobToLocal(uid, payload);
    notifyListeners();

    runtimeHooks?.onToast?.(
      `Import complete: ${payload.state.matchedCount} matched, ${payload.state.unmatchedCount} not found.`,
      payload.state.matchedCount > 0 ? 'success' : 'info'
    );
  } catch (err) {
    if (controller.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) {
      return;
    }
    const message = err instanceof Error ? err.message : 'Import failed unexpectedly.';
    payload.state = {
      ...payload.state,
      status: 'error',
      currentBatchLabel: undefined,
      errorMessage: message,
      updatedAt: Date.now(),
    };
    persistJobToLocal(uid, payload);
    notifyListeners();
    runtimeHooks?.onToast?.(message, 'error');
  } finally {
    if (controllersByUid.get(uid) === controller) {
      controllersByUid.delete(uid);
    }
  }
}

export function startNewImportJob(params: {
  uid: string | null | undefined;
  playlistName: string;
  sourceType: 'csv' | 'list';
  songs: ParsedImportSong[];
}): ImportJobState | null {
  const uid = normalizeVerifiedUid(params.uid);
  if (!uid) {
    runtimeHooks?.onToast?.('Please sign in to import playlists to your account.', 'error');
    return null;
  }

  const cappedSongs = params.songs.slice(0, MAX_IMPORT_SONGS);
  if (cappedSongs.length === 0) return null;

  activeOwnerUid = uid;
  const now = Date.now();
  const jobId = `${now}_${Math.random().toString(36).slice(2, 7)}`;

  const payload: PersistedJobPayload = {
    state: {
      jobId,
      ownerUid: uid,
      mode: 'new',
      playlistName: params.playlistName.trim().slice(0, 120) || 'Imported Playlist',
      sourceType: params.sourceType,
      status: 'running',
      totalCount: cappedSongs.length,
      processedCount: 0,
      matchedCount: 0,
      unmatchedCount: 0,
      unmatchedSongs: [],
      startedAt: now,
      updatedAt: now,
    },
    songs: cappedSongs,
    builtTracks: [],
    nextIndex: 0,
  };

  jobsByUid.set(uid, payload);
  persistJobToLocal(uid, payload);
  notifyListeners();

  void runImportJobLoop(uid);
  return { ...payload.state };
}

export function resumeImportJob(uidRaw: string | null | undefined): boolean {
  const uid = normalizeVerifiedUid(uidRaw);
  if (!uid) return false;
  const payload = jobsByUid.get(uid) || loadJobFromLocal(uid);
  if (!payload || payload.nextIndex >= payload.songs.length) return false;
  activeOwnerUid = uid;
  jobsByUid.set(uid, payload);
  void runImportJobLoop(uid);
  return true;
}

export function startRetryUnmatchedJob(params: {
  uid: string | null | undefined;
  playlist: Playlist;
}): ImportJobState | null {
  const uid = normalizeVerifiedUid(params.uid);
  if (!uid) {
    runtimeHooks?.onToast?.('Please sign in to retry unmatched songs.', 'error');
    return null;
  }

  const unmatchedTracks = params.playlist.tracks.filter(
    (t) => t.importStatus === 'not_found'
  );
  if (unmatchedTracks.length === 0) {
    runtimeHooks?.onToast?.('All songs in this playlist are already matched.', 'info');
    return null;
  }

  activeOwnerUid = uid;
  const now = Date.now();
  const jobId = `retry_${now}_${Math.random().toString(36).slice(2, 6)}`;
  const songs: ParsedImportSong[] = unmatchedTracks.map((t) => ({
    title: t.title,
    artist: t.artist,
    artists: t.artist.split(/\s*,\s*/).filter(Boolean),
    album: t.album && t.album !== 'Imported' ? t.album : undefined,
    duration: t.importOriginalDuration || (t.duration > 0 ? t.duration : undefined),
  }));

  const payload: PersistedJobPayload = {
    state: {
      jobId,
      ownerUid: uid,
      mode: 'retry',
      targetPlaylistId: params.playlist.id,
      playlistName: params.playlist.name,
      sourceType: params.playlist.importMeta?.sourceType || 'csv',
      status: 'running',
      totalCount: songs.length,
      processedCount: 0,
      matchedCount: 0,
      unmatchedCount: 0,
      unmatchedSongs: [],
      startedAt: now,
      updatedAt: now,
    },
    songs,
    builtTracks: new Array<Track>(songs.length),
    nextIndex: 0,
    basePlaylist: params.playlist,
    retryTrackIds: unmatchedTracks.map((t) => t.id),
  };

  jobsByUid.set(uid, payload);
  persistJobToLocal(uid, payload);
  notifyListeners();

  void runImportJobLoop(uid);
  return { ...payload.state };
}
