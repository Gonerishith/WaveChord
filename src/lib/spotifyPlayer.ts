// Official Spotify Web Playback SDK Controller (Premium accounts only).
// Never extracts or bypasses Spotify audio streams — exclusively delegates
// authorized playback to Spotify's official browser SDK device.
import { getVerifiedFirebaseIdToken } from '../services/appAuthService';

export interface SpotifyPlayerCallbacks {
  onTimeUpdate: (currentTimeSec: number, durationSec: number) => void;
  onPlayStateChange: (isPlaying: boolean) => void;
  onEnded: () => void;
  onError: (message: string) => void;
}

interface SpotifyPlayerInstance {
  connect: () => Promise<boolean>;
  disconnect: () => void;
  addListener: (event: string, cb: (data: any) => void) => void;
  pause: () => Promise<void>;
  resume: () => Promise<void>;
  seek: (positionMs: number) => Promise<void>;
  setVolume: (volume: number) => Promise<void>;
  getCurrentState: () => Promise<any>;
}

declare global {
  interface Window {
    Spotify?: {
      Player: new (options: {
        name: string;
        getOAuthToken: (cb: (token: string) => void) => void;
        volume?: number;
      }) => SpotifyPlayerInstance;
    };
    onSpotifyWebPlaybackSDKReady?: () => void;
  }
}

class SpotifySdkController {
  private sdkLoadPromise: Promise<void> | null = null;
  private player: SpotifyPlayerInstance | null = null;
  private deviceId: string | null = null;
  private sessionToken: string | null = null;
  private callbacks: SpotifyPlayerCallbacks | null = null;
  private currentVolume = 0.85;
  private lastKnownPositionSec = 0;
  private lastKnownDurationSec = 0;
  private lastPaused = true;
  private wasPlayingTrack = false;
  private pollTimer: number | null = null;

  setCallbacks(callbacks: SpotifyPlayerCallbacks) {
    this.callbacks = callbacks;
  }

  setSessionToken(token: string | null) {
    this.sessionToken = token;
  }

  private async fetchAccessToken(): Promise<string> {
    const headers: Record<string, string> = {};
    const idToken = await getVerifiedFirebaseIdToken();
    if (idToken) {
      headers.Authorization = `Bearer ${idToken}`;
    }
    if (this.sessionToken) {
      headers['x-spotify-session'] = this.sessionToken;
    }
    const res = await fetch('/api/spotify/token', { headers, credentials: 'include' });
    if (!res.ok) {
      const json = await res.json().catch(() => null);
      throw new Error(json?.error || 'Spotify Premium session unavailable.');
    }
    const json = (await res.json()) as { accessToken?: string };
    if (!json.accessToken) {
      throw new Error('Missing Spotify access token.');
    }
    return json.accessToken;
  }

  private loadSdkScript(): Promise<void> {
    if (typeof window === 'undefined') {
      return Promise.reject(new Error('Browser environment required.'));
    }
    if (window.Spotify?.Player) {
      return Promise.resolve();
    }
    if (this.sdkLoadPromise) {
      return this.sdkLoadPromise;
    }

    this.sdkLoadPromise = new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => {
        reject(new Error('Spotify Web Playback SDK timed out loading.'));
      }, 12000);

      const prevReady = window.onSpotifyWebPlaybackSDKReady;
      window.onSpotifyWebPlaybackSDKReady = () => {
        window.clearTimeout(timeout);
        prevReady?.();
        resolve();
      };

      const existing = document.querySelector('script[src="https://sdk.scdn.co/spotify-player.js"]');
      if (!existing) {
        const script = document.createElement('script');
        script.src = 'https://sdk.scdn.co/spotify-player.js';
        script.async = true;
        script.onerror = () => {
          window.clearTimeout(timeout);
          this.sdkLoadPromise = null;
          reject(new Error('Unable to load Spotify Web Playback SDK script.'));
        };
        document.body.appendChild(script);
      }
    });

    return this.sdkLoadPromise;
  }

  private startPolling() {
    this.stopPolling();
    this.pollTimer = window.setInterval(async () => {
      if (!this.player || this.lastPaused) return;
      try {
        const state = await this.player.getCurrentState();
        if (!state) return;
        const posSec = Math.max(0, (state.position || 0) / 1000);
        const durSec = Math.max(0, (state.duration || 0) / 1000);
        this.lastKnownPositionSec = posSec;
        if (durSec > 0) this.lastKnownDurationSec = durSec;
        this.callbacks?.onTimeUpdate(posSec, durSec);
      } catch {
        // Ignore transient SDK state polling errors
      }
    }, 500);
  }

  private stopPolling() {
    if (this.pollTimer !== null) {
      window.clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }

  private async ensurePlayerReady(): Promise<string> {
    if (this.deviceId && this.player) {
      return this.deviceId;
    }

    await this.loadSdkScript();
    if (!window.Spotify?.Player) {
      throw new Error('Spotify Web Playback SDK unavailable.');
    }

    return new Promise<string>((resolve, reject) => {
      let settled = false;
      const timeout = window.setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('Spotify player device failed to initialize in time.'));
        }
      }, 12000);

      const player = new window.Spotify!.Player({
        name: 'WaveChord Web Player',
        volume: this.currentVolume,
        getOAuthToken: (cb) => {
          this.fetchAccessToken()
            .then((token) => cb(token))
            .catch(() => cb(''));
        },
      });

      player.addListener('ready', ({ device_id }: { device_id: string }) => {
        this.deviceId = device_id;
        if (!settled) {
          settled = true;
          window.clearTimeout(timeout);
          resolve(device_id);
        }
      });

      player.addListener('not_ready', () => {
        this.deviceId = null;
      });

      player.addListener('initialization_error', ({ message }: { message: string }) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timeout);
          reject(new Error(message || 'Spotify SDK initialization error.'));
        }
      });

      player.addListener('authentication_error', ({ message }: { message: string }) => {
        if (!settled) {
          settled = true;
          window.clearTimeout(timeout);
          reject(new Error(message || 'Spotify authentication error.'));
        } else {
          this.callbacks?.onError(message || 'Spotify authentication expired.');
        }
      });

      player.addListener('account_error', ({ message }: { message: string }) => {
        const msg = message || 'Spotify Premium is required for Web Playback SDK streaming.';
        if (!settled) {
          settled = true;
          window.clearTimeout(timeout);
          reject(new Error(msg));
        } else {
          this.callbacks?.onError(msg);
        }
      });

      player.addListener('playback_error', ({ message }: { message: string }) => {
        this.callbacks?.onError(message || 'Spotify playback error.');
      });

      player.addListener('player_state_changed', (state: any) => {
        if (!state) return;
        const posSec = Math.max(0, (state.position || 0) / 1000);
        const durSec = Math.max(0, (state.duration || 0) / 1000);
        const paused = Boolean(state.paused);
        const endedAtZero =
          this.wasPlayingTrack &&
          paused &&
          state.position === 0 &&
          state.track_window?.previous_tracks?.length > 0;

        this.lastKnownPositionSec = posSec;
        if (durSec > 0) this.lastKnownDurationSec = durSec;
        this.lastPaused = paused;
        if (!paused) this.wasPlayingTrack = true;

        this.callbacks?.onTimeUpdate(posSec, durSec);
        this.callbacks?.onPlayStateChange(!paused);

        if (endedAtZero) {
          this.wasPlayingTrack = false;
          this.stopPolling();
          this.callbacks?.onEnded();
        } else if (!paused) {
          this.startPolling();
        } else {
          this.stopPolling();
        }
      });

      this.player = player;
      player.connect().then((ok) => {
        if (!ok && !settled) {
          settled = true;
          window.clearTimeout(timeout);
          reject(new Error('Could not connect to Spotify Web Playback SDK.'));
        }
      });
    });
  }

  async playUri(uri: string, startTimeSec = 0): Promise<void> {
    const [deviceId, token] = await Promise.all([this.ensurePlayerReady(), this.fetchAccessToken()]);
    this.wasPlayingTrack = false;
    this.lastKnownPositionSec = Math.max(0, startTimeSec);

    const res = await fetch(
      `https://api.spotify.com/v1/me/player/play?device_id=${encodeURIComponent(deviceId)}`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          uris: [uri],
          position_ms: Math.max(0, Math.round(startTimeSec * 1000)),
        }),
      }
    );

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Spotify playback rejected (HTTP ${res.status})${errText ? `: ${errText.slice(0, 100)}` : ''}`);
    }
    this.lastPaused = false;
    this.startPolling();
  }

  async pause(): Promise<void> {
    this.stopPolling();
    try {
      await this.player?.pause();
    } catch {
      // Ignore if device inactive
    }
  }

  async resume(): Promise<void> {
    await this.player?.resume();
    this.startPolling();
  }

  async seek(seconds: number): Promise<void> {
    const ms = Math.max(0, Math.round(seconds * 1000));
    this.lastKnownPositionSec = Math.max(0, seconds);
    await this.player?.seek(ms);
  }

  async setVolume(vol: number): Promise<void> {
    this.currentVolume = Math.max(0, Math.min(1, vol));
    try {
      await this.player?.setVolume(this.currentVolume);
    } catch {
      // Ignore
    }
  }

  getAccurateCurrentTime(): number {
    return this.lastKnownPositionSec;
  }

  disconnect(): void {
    this.stopPolling();
    try {
      this.player?.disconnect();
    } catch {
      // Ignore
    }
    this.player = null;
    this.deviceId = null;
    this.lastPaused = true;
    this.wasPlayingTrack = false;
  }
}

export const spotifyPlayer = new SpotifySdkController();
