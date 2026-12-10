export const EQ_FREQUENCIES = [60, 230, 910, 3600, 14000] as const;
export const EQ_LABELS = ['60 Hz', '230 Hz', '910 Hz', '3.6 kHz', '14 kHz'] as const;

export const EQ_PRESETS: Record<string, number[]> = {
  Flat: [0, 0, 0, 0, 0],
  Acoustic: [2, 1, 0, 2, 3],
  'Bass Rich': [6, 4, 0, 1, 2],
  'Vocal Clarity': [-2, 0, 4, 4, 2],
  Electronic: [5, 2, -1, 3, 5],
  'Late Night': [3, 1, -2, -1, -2],
};

export interface AudioEngineCallbacks {
  onTimeUpdate: (currentTime: number, duration: number) => void;
  onEnded: () => void;
  onPlayStateChange: (isPlaying: boolean) => void;
  onPlaying?: () => void;
  onBufferingChange?: (isBuffering: boolean) => void;
  onError: (message: string) => void;
}

class WaveChordAudioEngine {
  private primaryAudio: HTMLAudioElement;
  private fadingAudio: HTMLAudioElement | null = null;
  private audioCtx: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private bassFilter: BiquadFilterNode | null = null;
  private analyser: AnalyserNode | null = null;
  private gainNode: GainNode | null = null;
  private graphConnected = false;
  private graphDisabledForCors = false;
  private activeObjectUrl: string | null = null;
  private targetVolume = 0.85;
  private eqEnabled = false;
  private eqGains = [0, 0, 0, 0, 0];
  private bassBoostDb = 0;
  private playbackRate = 1;
  private fadeTimer: number | null = null;
  private pendingStartTime = 0;
  private callbacks: AudioEngineCallbacks | null = null;

  constructor() {
    this.primaryAudio = this.createAudioElement(true);
    this.attachEvents(this.primaryAudio);
  }

  private createAudioElement(withCors: boolean): HTMLAudioElement {
    const el = new Audio();
    el.preload = 'auto';
    if (withCors) {
      el.crossOrigin = 'anonymous';
    }
    return el;
  }

  private attachEvents(el: HTMLAudioElement) {
    el.addEventListener('timeupdate', () => {
      if (el !== this.primaryAudio) return;
      const dur = Number.isFinite(el.duration) ? el.duration : 0;
      this.callbacks?.onTimeUpdate(el.currentTime, dur);
    });
    el.addEventListener('loadedmetadata', () => {
      if (el !== this.primaryAudio) return;
      if (this.pendingStartTime > 0 && Number.isFinite(el.duration) && el.duration > 1) {
        const clamped = Math.min(this.pendingStartTime, Math.max(0, el.duration - 0.5));
        this.pendingStartTime = 0;
        try {
          el.currentTime = clamped;
        } catch {
          // Will retry on canplay if seekable range wasn't ready
          this.pendingStartTime = clamped;
        }
      }
      const dur = Number.isFinite(el.duration) ? el.duration : 0;
      this.callbacks?.onTimeUpdate(el.currentTime, dur);
    });
    el.addEventListener('ended', () => {
      if (el !== this.primaryAudio) return;
      this.callbacks?.onEnded();
    });
    el.addEventListener('play', () => {
      if (el !== this.primaryAudio) return;
      this.callbacks?.onPlayStateChange(true);
    });
    el.addEventListener('playing', () => {
      if (el !== this.primaryAudio) return;
      this.callbacks?.onBufferingChange?.(false);
      this.callbacks?.onPlaying?.();
    });
    el.addEventListener('canplay', () => {
      if (el !== this.primaryAudio) return;
      if (this.pendingStartTime > 0) {
        const clamped =
          Number.isFinite(el.duration) && el.duration > 1
            ? Math.min(this.pendingStartTime, Math.max(0, el.duration - 0.5))
            : this.pendingStartTime;
        this.pendingStartTime = 0;
        try {
          el.currentTime = clamped;
        } catch {
          // Ignore seek rejection
        }
      }
      this.callbacks?.onBufferingChange?.(false);
    });
    el.addEventListener('waiting', () => {
      if (el !== this.primaryAudio) return;
      this.callbacks?.onBufferingChange?.(true);
    });
    el.addEventListener('pause', () => {
      if (el !== this.primaryAudio) return;
      this.callbacks?.onBufferingChange?.(false);
      this.callbacks?.onPlayStateChange(false);
    });
    el.addEventListener('error', () => {
      if (el !== this.primaryAudio) return;
      this.callbacks?.onBufferingChange?.(false);
      // If CORS-mode audio failed on a remote host, retry once without crossOrigin
      if (el.crossOrigin === 'anonymous' && el.src && !el.src.startsWith('blob:')) {
        const currentSrc = el.src;
        this.graphDisabledForCors = true;
        this.teardownWebAudio();
        const fallbackEl = this.createAudioElement(false);
        this.attachEvents(fallbackEl);
        this.primaryAudio = fallbackEl;
        this.primaryAudio.volume = this.targetVolume;
        this.primaryAudio.playbackRate = this.playbackRate;
        this.primaryAudio.src = currentSrc;
        this.primaryAudio.play().catch(() => {
          this.callbacks?.onError('Audio stream could not be played by this browser.');
        });
        return;
      }
      // If primary Audius node failed, failover once to secondary discovery node
      if (el.src && el.src.includes('https://api.audius.co/')) {
        const altSrc = el.src.replace('https://api.audius.co/', 'https://discoveryprovider.audius.co/');
        el.src = altSrc;
        el.play().catch(() => {
          this.callbacks?.onError('Audius stream is temporarily unreachable. Try another track.');
        });
        return;
      }
      this.callbacks?.onError('Unable to stream this track. Try another track or provider.');
    });
  }

  private teardownWebAudio() {
    try {
      this.sourceNode?.disconnect();
      this.eqFilters.forEach((f) => f.disconnect());
      this.bassFilter?.disconnect();
      this.analyser?.disconnect();
      this.gainNode?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    this.sourceNode = null;
    this.eqFilters = [];
    this.bassFilter = null;
    this.analyser = null;
    this.gainNode = null;
    this.graphConnected = false;
  }

  private ensureWebAudioGraph() {
    if (this.graphConnected || this.graphDisabledForCors) return;
    if (typeof window === 'undefined') return;
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      if (!this.audioCtx) {
        this.audioCtx = new AudioCtx();
      }
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
      if (this.primaryAudio.crossOrigin !== 'anonymous') {
        return;
      }
      this.sourceNode = this.audioCtx.createMediaElementSource(this.primaryAudio);
      this.eqFilters = EQ_FREQUENCIES.map((freq, idx) => {
        const filter = this.audioCtx!.createBiquadFilter();
        filter.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
        filter.frequency.value = freq;
        filter.Q.value = 1.1;
        filter.gain.value = this.eqEnabled ? this.eqGains[idx] || 0 : 0;
        return filter;
      });

      this.bassFilter = this.audioCtx.createBiquadFilter();
      this.bassFilter.type = 'lowshelf';
      this.bassFilter.frequency.value = 95;
      this.bassFilter.gain.value = this.bassBoostDb;

      this.analyser = this.audioCtx.createAnalyser();
      this.analyser.fftSize = 128;
      this.analyser.smoothingTimeConstant = 0.78;

      this.gainNode = this.audioCtx.createGain();
      this.gainNode.gain.value = 1;

      let prev: AudioNode = this.sourceNode;
      for (const filter of this.eqFilters) {
        prev.connect(filter);
        prev = filter;
      }
      prev.connect(this.bassFilter);
      this.bassFilter.connect(this.analyser);
      this.analyser.connect(this.gainNode);
      this.gainNode.connect(this.audioCtx.destination);

      this.graphConnected = true;
    } catch {
      this.graphDisabledForCors = true;
    }
  }

  setCallbacks(callbacks: AudioEngineCallbacks) {
    this.callbacks = callbacks;
  }

  async loadAndPlay(
    src: string,
    options: { isBlob?: boolean; crossfadeSeconds?: number; startTime?: number; autoplay?: boolean }
  ): Promise<void> {
    if (this.fadeTimer !== null) {
      window.clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }

    const crossfade = Math.min(12, Math.max(0, options.crossfadeSeconds || 0));
    const shouldCrossfade = crossfade > 0 && !this.primaryAudio.paused && this.primaryAudio.src;

    if (shouldCrossfade) {
      // Fade out previous audio cleanly without leaving overlapping tracks
      if (this.fadingAudio) {
        this.fadingAudio.pause();
        this.fadingAudio.src = '';
      }
      const prevEl = this.primaryAudio;
      this.fadingAudio = prevEl;
      const startVol = prevEl.volume;

      // Fresh primary element
      this.teardownWebAudio();
      this.graphDisabledForCors = false;
      this.primaryAudio = this.createAudioElement(true);
      this.attachEvents(this.primaryAudio);

      const steps = 16;
      const stepMs = Math.max(40, (crossfade * 1000) / steps);
      let step = 0;
      this.primaryAudio.volume = 0;

      this.fadeTimer = window.setInterval(() => {
        step++;
        const progress = Math.min(1, step / steps);
        if (this.fadingAudio) {
          this.fadingAudio.volume = Math.max(0, startVol * (1 - progress));
        }
        this.primaryAudio.volume = Math.min(this.targetVolume, this.targetVolume * progress);
        if (progress >= 1) {
          if (this.fadeTimer !== null) window.clearInterval(this.fadeTimer);
          this.fadeTimer = null;
          if (this.fadingAudio) {
            this.fadingAudio.pause();
            this.fadingAudio.src = '';
            this.fadingAudio = null;
          }
        }
      }, stepMs);
    } else {
      if (this.fadingAudio) {
        this.fadingAudio.pause();
        this.fadingAudio.src = '';
        this.fadingAudio = null;
      }
      this.primaryAudio.pause();
      if ((options.isBlob || src.startsWith('/')) && this.graphDisabledForCors) {
        this.graphDisabledForCors = false;
        this.teardownWebAudio();
        this.primaryAudio = this.createAudioElement(true);
        this.attachEvents(this.primaryAudio);
      }
      this.primaryAudio.volume = this.targetVolume;
    }

    if (this.activeObjectUrl && this.activeObjectUrl !== src) {
      URL.revokeObjectURL(this.activeObjectUrl);
      this.activeObjectUrl = null;
    }
    if (options.isBlob) {
      this.activeObjectUrl = src;
    }

    this.pendingStartTime = options.startTime && options.startTime > 0 ? options.startTime : 0;
    this.primaryAudio.src = src;
    this.primaryAudio.playbackRate = this.playbackRate;
    if (this.pendingStartTime > 0) {
      try {
        this.primaryAudio.currentTime = this.pendingStartTime;
      } catch {
        // Applied on loadedmetadata / canplay once headers arrive
      }
    }

    this.ensureWebAudioGraph();
    if (this.audioCtx?.state === 'suspended') {
      this.audioCtx.resume().catch(() => {});
    }

    if (options.autoplay !== false) {
      try {
        await this.primaryAudio.play();
      } catch (err) {
        // If CORS mode failed on a remote redirect (e.g. direct Audius storage node), retry immediately without crossOrigin
        if (
          this.primaryAudio.crossOrigin === 'anonymous' &&
          !src.startsWith('blob:') &&
          !src.startsWith('/')
        ) {
          this.graphDisabledForCors = true;
          this.teardownWebAudio();
          const fallbackEl = this.createAudioElement(false);
          this.attachEvents(fallbackEl);
          this.primaryAudio = fallbackEl;
          this.primaryAudio.volume = this.targetVolume;
          this.primaryAudio.playbackRate = this.playbackRate;
          this.primaryAudio.src = src;
          await this.primaryAudio.play();
          return;
        }
        throw err;
      }
    }
  }

  async play(): Promise<void> {
    if (this.audioCtx?.state === 'suspended') {
      await this.audioCtx.resume().catch(() => {});
    }
    await this.primaryAudio.play();
  }

  pause(): void {
    this.primaryAudio.pause();
    if (this.fadingAudio) {
      this.fadingAudio.pause();
    }
  }

  stop(): void {
    this.pendingStartTime = 0;
    this.primaryAudio.pause();
    this.primaryAudio.removeAttribute('src');
    this.primaryAudio.load();
    if (this.fadingAudio) {
      this.fadingAudio.pause();
      this.fadingAudio.src = '';
      this.fadingAudio = null;
    }
  }

  seek(seconds: number): void {
    if (!Number.isFinite(seconds)) return;
    const clamped = Math.max(0, Math.min(seconds, this.primaryAudio.duration || seconds));
    this.primaryAudio.currentTime = clamped;
  }

  setVolume(vol: number): void {
    this.targetVolume = Math.max(0, Math.min(1, vol));
    this.primaryAudio.volume = this.targetVolume;
  }

  setPlaybackSpeed(rate: number): void {
    this.playbackRate = Math.max(0.5, Math.min(2.0, rate));
    this.primaryAudio.playbackRate = this.playbackRate;
  }

  setEqualizer(enabled: boolean, gains: number[], bassBoostDb: number): void {
    this.eqEnabled = enabled;
    this.eqGains = gains.slice(0, 5);
    this.bassBoostDb = Math.max(0, Math.min(12, bassBoostDb));
    this.eqFilters.forEach((filter, idx) => {
      filter.gain.value = enabled ? this.eqGains[idx] || 0 : 0;
    });
    if (this.bassFilter) {
      this.bassFilter.gain.value = enabled ? this.bassBoostDb : 0;
    }
  }

  getFrequencyData(): Uint8Array | null {
    if (!this.analyser || this.primaryAudio.paused) return null;
    const data = new Uint8Array(this.analyser.frequencyBinCount);
    this.analyser.getByteFrequencyData(data);
    return data;
  }

  isWebAudioActive(): boolean {
    return this.graphConnected && !this.graphDisabledForCors;
  }

  isPlayingNative(): boolean {
    return Boolean(this.primaryAudio.src) && !this.primaryAudio.paused;
  }

  getAccurateCurrentTime(): number {
    return Number.isFinite(this.primaryAudio.currentTime) ? this.primaryAudio.currentTime : 0;
  }

  getAudioElement(): HTMLAudioElement {
    return this.primaryAudio;
  }

  getSampleRateHz(): number {
    return this.audioCtx?.sampleRate || 44100;
  }

  async setSinkId(sinkId: string): Promise<boolean> {
    let applied = false;
    try {
      const el = this.primaryAudio as HTMLAudioElement & {
        setSinkId?: (id: string) => Promise<void>;
      };
      if (typeof el.setSinkId === 'function') {
        await el.setSinkId(sinkId);
        applied = true;
      }
    } catch {
      // Browser declined or sink unavailable
    }
    try {
      const ctx = this.audioCtx as (AudioContext & { setSinkId?: (id: string) => Promise<void> }) | null;
      if (ctx && typeof ctx.setSinkId === 'function') {
        await ctx.setSinkId(sinkId);
        applied = true;
      }
    } catch {
      // Ignore AudioContext sink error
    }
    return applied;
  }
}

export const audioEngine = new WaveChordAudioEngine();
