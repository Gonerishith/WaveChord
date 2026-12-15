import type {
  AudioHardwareCapabilities,
  BitPerfectMode,
  DynamicToneSpread,
  EqMode,
  OutputPrecision,
} from '../types/music';
import {
  computeDynamicToneFilterSpec,
  computeHeadroomPreampDb,
  computeStereoBalanceGains,
  dbToLinear,
  EQ_FREQUENCIES,
  EQ_LABELS,
  EQ_PRESET_NAMES,
  EQ_PRESETS,
  EQ_SHORT_LABELS,
  isSkipSilenceCompatible,
  migrateLegacyEqBands,
} from './audioPresets';
import type { SilenceSegment } from './automixAnalyzer';

export {
  EQ_FREQUENCIES,
  EQ_LABELS,
  EQ_PRESET_NAMES,
  EQ_PRESETS,
  EQ_SHORT_LABELS,
};

export interface AudioEngineDspConfig {
  eqEnabled: boolean;
  eqMode: EqMode;
  eqGains: number[]; // 7 bands: 60..14000 Hz
  dynamicToneWarmth: number; // -10 .. +10
  dynamicToneMidrange: number; // -10 .. +10
  dynamicToneSpread: DynamicToneSpread;
  stereoBalance: number; // -1.00 .. +1.00
  bassBoostDb: number; // 0 .. 12
  spatialAudioEnabled: boolean;
  loudnessNormalization: boolean;
  disableNormalizationOnSpeaker: boolean;
  activeRouteType: string;
  loudnessGainDb: number; // computed from track LUFS (-12 .. +8 dB)
  bitPerfectMode: BitPerfectMode;
  outputPrecision: OutputPrecision;
  skipSilenceEnabled: boolean;
}

export interface AudioEngineCallbacks {
  onTimeUpdate: (currentTime: number, duration: number) => void;
  onEnded: () => void;
  onPlayStateChange: (isPlaying: boolean) => void;
  onFirstAudioData?: (info: {
    loadedDataAtMs: number;
    networkTtfbMs: number | null;
    src: string;
  }) => void;
  onPlaying?: () => void;
  onBufferingChange?: (isBuffering: boolean) => void;
  onError: (message: string) => void;
}

const DEFAULT_DSP_CONFIG: AudioEngineDspConfig = {
  eqEnabled: false,
  eqMode: 'manual',
  eqGains: [0, 0, 0, 0, 0, 0, 0],
  dynamicToneWarmth: 0,
  dynamicToneMidrange: 0,
  dynamicToneSpread: 'broad',
  stereoBalance: 0,
  bassBoostDb: 0,
  spatialAudioEnabled: false,
  loudnessNormalization: true,
  disableNormalizationOnSpeaker: true,
  activeRouteType: 'phone-speaker',
  loudnessGainDb: 0,
  bitPerfectMode: 'off',
  outputPrecision: 'float32',
  skipSilenceEnabled: false,
};

class WaveChordAudioEngine {
  private primaryAudio: HTMLAudioElement;
  private fadingAudio: HTMLAudioElement | null = null;
  private audioCtx: AudioContext | null = null;
  private sourceNode: MediaElementAudioSourceNode | null = null;
  private primaryDeckGain: GainNode | null = null;
  private fadingSourceNode: MediaElementAudioSourceNode | null = null;
  private fadingDeckGain: GainNode | null = null;

  // Web Audio DSP Graph Nodes
  private preampGainNode: GainNode | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private dynamicLowShelf: BiquadFilterNode | null = null;
  private dynamicMidPeak: BiquadFilterNode | null = null;
  private dynamicHighShelf: BiquadFilterNode | null = null;
  private bassFilter: BiquadFilterNode | null = null;
  private balanceSplitter: ChannelSplitterNode | null = null;
  private balanceLeftGain: GainNode | null = null;
  private balanceRightGain: GainNode | null = null;
  private balanceMerger: ChannelMergerNode | null = null;
  // Mid/Side stereo widening network: L_out = c*L - s*R, R_out = c*R - s*L
  private spatialSplitter: ChannelSplitterNode | null = null;
  private spatialLL: GainNode | null = null;
  private spatialRR: GainNode | null = null;
  private spatialLR: GainNode | null = null;
  private spatialRL: GainNode | null = null;
  private spatialMerger: ChannelMergerNode | null = null;
  private loudnessGainNode: GainNode | null = null;
  private softLimiterNode: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private masterGainNode: GainNode | null = null;

  private graphConnected = false;
  private dspChainBuilt = false;
  private graphDisabledForCors = false;
  private activeObjectUrl: string | null = null;
  private targetVolume = 0.85;
  private playbackRate = 1;
  private dspConfig: AudioEngineDspConfig = { ...DEFAULT_DSP_CONFIG };

  private silenceSegments: SilenceSegment[] = [];
  private lastSilenceSkipAtMs = 0;

  private fadeTimer: number | null = null;
  private sleepFadeTimer: number | null = null;
  private isSleepFadingOut = false;
  private pendingStartTime = 0;
  private preloadedUrls = new Set<string>();
  private callbacks: AudioEngineCallbacks | null = null;

  constructor() {
    this.primaryAudio = this.createAudioElement(true);
    if (typeof Audio !== 'undefined') {
      this.attachEvents(this.primaryAudio);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') {
          if (this.audioCtx && this.audioCtx.state === 'suspended') {
            this.audioCtx.resume().catch(() => {});
          }
        }
      });
    }
  }

  private createAudioElement(withCors: boolean): HTMLAudioElement {
    if (typeof Audio === 'undefined') {
      return {
        preload: 'auto',
        crossOrigin: withCors ? 'anonymous' : null,
        paused: true,
        currentTime: 0,
        duration: 0,
        volume: 1,
        playbackRate: 1,
      } as unknown as HTMLAudioElement;
    }
    const el = new Audio();
    el.preload = 'auto';
    if (withCors) {
      el.crossOrigin = 'anonymous';
    }
    el.setAttribute('playsinline', 'true');
    el.setAttribute('webkit-playsinline', 'true');
    el.setAttribute('x-webkit-airplay', 'allow');
    return el;
  }

  private maybeSkipSilence(el: HTMLAudioElement): void {
    const compat = isSkipSilenceCompatible(
      this.dspConfig.outputPrecision,
      this.dspConfig.bitPerfectMode,
      'web'
    );
    if (!this.dspConfig.skipSilenceEnabled || !compat.compatible) return;
    if (this.silenceSegments.length === 0) return;
    if (el.paused || !Number.isFinite(el.currentTime) || !Number.isFinite(el.duration)) return;

    const nowMs = Date.now();
    if (nowMs - this.lastSilenceSkipAtMs < 350) return;

    const t = el.currentTime;
    for (const seg of this.silenceSegments) {
      // Only jump if inside the silence region with >= 180ms remaining
      if (t >= seg.startSec + 0.04 && t < seg.endSec - 0.18) {
        const jumpTarget = Math.min(el.duration - 0.15, seg.endSec - 0.03);
        if (jumpTarget > t + 0.12) {
          this.lastSilenceSkipAtMs = nowMs;
          try {
            el.currentTime = jumpTarget;
            this.callbacks?.onTimeUpdate(jumpTarget, el.duration);
          } catch {
            // Seek ignored if unbuffered
          }
          break;
        }
      }
    }
  }

  private attachEvents(el: HTMLAudioElement) {
    el.addEventListener('timeupdate', () => {
      if (el !== this.primaryAudio) return;
      this.maybeSkipSilence(el);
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
          this.pendingStartTime = clamped;
        }
      }
      const dur = Number.isFinite(el.duration) ? el.duration : 0;
      this.callbacks?.onTimeUpdate(el.currentTime, dur);
    });
    el.addEventListener('loadeddata', () => {
      if (el !== this.primaryAudio) return;
      const src = el.currentSrc || el.src || '';
      let networkTtfbMs: number | null = null;
      if (src && typeof performance !== 'undefined' && typeof performance.getEntriesByName === 'function') {
        const entries = performance.getEntriesByName(src) as PerformanceResourceTiming[];
        const latest = entries.length > 0 ? entries[entries.length - 1] : null;
        if (latest && latest.responseStart > 0) {
          const originStart = latest.requestStart > 0 ? latest.requestStart : latest.startTime;
          const delta = latest.responseStart - originStart;
          if (Number.isFinite(delta) && delta >= 0) {
            networkTtfbMs = Math.round(delta);
          }
        }
      }
      this.callbacks?.onFirstAudioData?.({
        loadedDataAtMs: typeof performance !== 'undefined' ? performance.now() : Date.now(),
        networkTtfbMs,
        src,
      });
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

  private cleanupFadingDeck() {
    if (this.fadingAudio) {
      try {
        this.fadingAudio.pause();
        this.fadingAudio.src = '';
      } catch {
        // Ignore cleanup failure
      }
      this.fadingAudio = null;
    }
    if (this.fadingSourceNode) {
      try {
        this.fadingSourceNode.disconnect();
      } catch {
        // Ignore disconnect error
      }
      this.fadingSourceNode = null;
    }
    if (this.fadingDeckGain && this.audioCtx) {
      try {
        this.fadingDeckGain.gain.setValueAtTime(0, this.audioCtx.currentTime);
      } catch {
        // Ignore
      }
    }
  }

  private teardownWebAudio() {
    this.cleanupFadingDeck();
    try {
      this.sourceNode?.disconnect();
      this.primaryDeckGain?.disconnect();
      this.fadingDeckGain?.disconnect();
      this.preampGainNode?.disconnect();
      this.eqFilters.forEach((f) => f.disconnect());
      this.dynamicLowShelf?.disconnect();
      this.dynamicMidPeak?.disconnect();
      this.dynamicHighShelf?.disconnect();
      this.bassFilter?.disconnect();
      this.balanceSplitter?.disconnect();
      this.balanceLeftGain?.disconnect();
      this.balanceRightGain?.disconnect();
      this.balanceMerger?.disconnect();
      this.spatialSplitter?.disconnect();
      this.spatialLL?.disconnect();
      this.spatialRR?.disconnect();
      this.spatialLR?.disconnect();
      this.spatialRL?.disconnect();
      this.spatialMerger?.disconnect();
      this.loudnessGainNode?.disconnect();
      this.softLimiterNode?.disconnect();
      this.analyser?.disconnect();
      this.masterGainNode?.disconnect();
    } catch {
      // Ignore disconnect errors
    }
    this.sourceNode = null;
    this.primaryDeckGain = null;
    this.fadingDeckGain = null;
    this.preampGainNode = null;
    this.eqFilters = [];
    this.dynamicLowShelf = null;
    this.dynamicMidPeak = null;
    this.dynamicHighShelf = null;
    this.bassFilter = null;
    this.balanceSplitter = null;
    this.balanceLeftGain = null;
    this.balanceRightGain = null;
    this.balanceMerger = null;
    this.spatialSplitter = null;
    this.spatialLL = null;
    this.spatialRR = null;
    this.spatialLR = null;
    this.spatialRL = null;
    this.spatialMerger = null;
    this.loudnessGainNode = null;
    this.softLimiterNode = null;
    this.analyser = null;
    this.masterGainNode = null;
    this.graphConnected = false;
    this.dspChainBuilt = false;
  }

  private buildDspChainNodes(ctx: AudioContext) {
    if (this.dspChainBuilt && this.preampGainNode) return;

    this.primaryDeckGain = ctx.createGain();
    this.primaryDeckGain.gain.value = 1;
    this.fadingDeckGain = ctx.createGain();
    this.fadingDeckGain.gain.value = 0;

    this.preampGainNode = ctx.createGain();
    this.preampGainNode.gain.value = 1;

    this.eqFilters = EQ_FREQUENCIES.map((freq, idx) => {
      const filter = ctx.createBiquadFilter();
      filter.type = idx === 0 ? 'lowshelf' : idx === EQ_FREQUENCIES.length - 1 ? 'highshelf' : 'peaking';
      filter.frequency.value = freq;
      filter.Q.value = idx === 0 || idx === EQ_FREQUENCIES.length - 1 ? 0.707 : 1.2;
      filter.gain.value = 0;
      return filter;
    });

    this.dynamicLowShelf = ctx.createBiquadFilter();
    this.dynamicLowShelf.type = 'lowshelf';
    this.dynamicLowShelf.frequency.value = 210;
    this.dynamicLowShelf.gain.value = 0;

    this.dynamicMidPeak = ctx.createBiquadFilter();
    this.dynamicMidPeak.type = 'peaking';
    this.dynamicMidPeak.frequency.value = 950;
    this.dynamicMidPeak.Q.value = 0.55;
    this.dynamicMidPeak.gain.value = 0;

    this.dynamicHighShelf = ctx.createBiquadFilter();
    this.dynamicHighShelf.type = 'highshelf';
    this.dynamicHighShelf.frequency.value = 4200;
    this.dynamicHighShelf.gain.value = 0;

    this.bassFilter = ctx.createBiquadFilter();
    this.bassFilter.type = 'lowshelf';
    this.bassFilter.frequency.value = 95;
    this.bassFilter.gain.value = 0;

    // Stereo L/R Balance stage
    this.balanceSplitter = ctx.createChannelSplitter(2);
    this.balanceLeftGain = ctx.createGain();
    this.balanceRightGain = ctx.createGain();
    this.balanceMerger = ctx.createChannelMerger(2);

    // True Mid/Side Spatial Widener stage
    this.spatialSplitter = ctx.createChannelSplitter(2);
    this.spatialLL = ctx.createGain();
    this.spatialRR = ctx.createGain();
    this.spatialLR = ctx.createGain();
    this.spatialRL = ctx.createGain();
    this.spatialMerger = ctx.createChannelMerger(2);

    // Loudness Normalization & Soft Limiter
    this.loudnessGainNode = ctx.createGain();
    this.loudnessGainNode.gain.value = 1;

    this.softLimiterNode = ctx.createDynamicsCompressor();
    this.softLimiterNode.threshold.value = -1.2;
    this.softLimiterNode.knee.value = 6;
    this.softLimiterNode.ratio.value = 12;
    this.softLimiterNode.attack.value = 0.002;
    this.softLimiterNode.release.value = 0.08;

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 128;
    this.analyser.smoothingTimeConstant = 0.78;

    this.masterGainNode = ctx.createGain();
    this.masterGainNode.gain.value = 1;

    // Both decks sum cleanly into preampGainNode
    this.primaryDeckGain.connect(this.preampGainNode);
    this.fadingDeckGain.connect(this.preampGainNode);

    let prev: AudioNode = this.preampGainNode;
    for (const filter of this.eqFilters) {
      prev.connect(filter);
      prev = filter;
    }
    prev.connect(this.dynamicLowShelf);
    this.dynamicLowShelf.connect(this.dynamicMidPeak);
    this.dynamicMidPeak.connect(this.dynamicHighShelf);
    this.dynamicHighShelf.connect(this.bassFilter);

    // Balance split & merge
    this.bassFilter.connect(this.balanceSplitter);
    this.balanceSplitter.connect(this.balanceLeftGain, 0);
    this.balanceSplitter.connect(this.balanceRightGain, 1);
    this.balanceLeftGain.connect(this.balanceMerger, 0, 0);
    this.balanceRightGain.connect(this.balanceMerger, 0, 1);

    // Spatial Mid/Side matrix
    this.balanceMerger.connect(this.spatialSplitter);
    this.spatialSplitter.connect(this.spatialLL, 0);
    this.spatialSplitter.connect(this.spatialLR, 1);
    this.spatialSplitter.connect(this.spatialRL, 0);
    this.spatialSplitter.connect(this.spatialRR, 1);
    this.spatialLL.connect(this.spatialMerger, 0, 0);
    this.spatialLR.connect(this.spatialMerger, 0, 0);
    this.spatialRL.connect(this.spatialMerger, 0, 1);
    this.spatialRR.connect(this.spatialMerger, 0, 1);

    this.spatialMerger.connect(this.loudnessGainNode);
    this.loudnessGainNode.connect(this.softLimiterNode);
    this.softLimiterNode.connect(this.analyser);
    this.analyser.connect(this.masterGainNode);
    this.masterGainNode.connect(ctx.destination);

    this.dspChainBuilt = true;
  }

  private ensureWebAudioGraph() {
    if (this.graphConnected || this.graphDisabledForCors) return;
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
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

      const ctx = this.audioCtx;
      this.buildDspChainNodes(ctx);
      if (!this.sourceNode && this.primaryDeckGain) {
        this.sourceNode = ctx.createMediaElementSource(this.primaryAudio);
        this.sourceNode.connect(this.primaryDeckGain);
      }

      this.graphConnected = Boolean(this.sourceNode);
      this.applyDspParametersToNodes();
    } catch {
      this.graphDisabledForCors = true;
    }
  }

  private applyDspParametersToNodes(): void {
    if (!this.graphConnected || !this.audioCtx) return;

    const cfg = this.dspConfig;
    const bitPerfectActive = cfg.bitPerfectMode !== 'off';
    const now = this.audioCtx.currentTime;

    const eqActive = !bitPerfectActive && cfg.eqEnabled;
    const isDynamicEq = eqActive && cfg.eqMode === 'dynamic';
    const isManualEq = eqActive && cfg.eqMode !== 'dynamic';

    // Manual 7-band EQ filters
    const bands = migrateLegacyEqBands(cfg.eqGains);
    this.eqFilters.forEach((filter, idx) => {
      filter.gain.setTargetAtTime(isManualEq ? bands[idx] || 0 : 0, now, 0.018);
    });

    // Dynamic 2D Tone filters
    const dynSpec = computeDynamicToneFilterSpec(
      cfg.dynamicToneWarmth,
      cfg.dynamicToneMidrange,
      cfg.dynamicToneSpread
    );
    if (this.dynamicLowShelf) {
      this.dynamicLowShelf.frequency.setTargetAtTime(dynSpec.lowShelfFreqHz, now, 0.02);
      this.dynamicLowShelf.Q.setTargetAtTime(dynSpec.lowShelfQ, now, 0.02);
      this.dynamicLowShelf.gain.setTargetAtTime(isDynamicEq ? dynSpec.lowShelfGainDb : 0, now, 0.02);
    }
    if (this.dynamicMidPeak) {
      this.dynamicMidPeak.frequency.setTargetAtTime(dynSpec.midFreqHz, now, 0.02);
      this.dynamicMidPeak.Q.setTargetAtTime(dynSpec.midQ, now, 0.02);
      this.dynamicMidPeak.gain.setTargetAtTime(isDynamicEq ? dynSpec.midGainDb : 0, now, 0.02);
    }
    if (this.dynamicHighShelf) {
      this.dynamicHighShelf.frequency.setTargetAtTime(dynSpec.highShelfFreqHz, now, 0.02);
      this.dynamicHighShelf.Q.setTargetAtTime(dynSpec.highShelfQ, now, 0.02);
      this.dynamicHighShelf.gain.setTargetAtTime(isDynamicEq ? dynSpec.highShelfGainDb : 0, now, 0.02);
    }

    // Bass Boost shelf
    if (this.bassFilter) {
      const bassDb = !bitPerfectActive && cfg.eqEnabled ? Math.max(0, Math.min(12, cfg.bassBoostDb)) : 0;
      this.bassFilter.gain.setTargetAtTime(bassDb, now, 0.02);
    }

    // Headroom preamp compensation (active when EQ is enabled)
    if (this.preampGainNode) {
      let preampDb = 0;
      if (isManualEq) {
        preampDb = computeHeadroomPreampDb(bands, cfg.bassBoostDb);
      } else if (isDynamicEq) {
        preampDb = computeHeadroomPreampDb(
          [dynSpec.lowShelfGainDb, dynSpec.midGainDb, dynSpec.highShelfGainDb],
          cfg.bassBoostDb
        );
      }
      this.preampGainNode.gain.setTargetAtTime(dbToLinear(preampDb), now, 0.02);
    }

    // L/R Stereo Balance (always active inside Equalizer panel when eqEnabled, bypassed in bit-perfect)
    const { leftGain, rightGain } = bitPerfectActive || !cfg.eqEnabled
      ? { leftGain: 1, rightGain: 1 }
      : computeStereoBalanceGains(cfg.stereoBalance);
    this.balanceLeftGain?.gain.setTargetAtTime(leftGain, now, 0.02);
    this.balanceRightGain?.gain.setTargetAtTime(rightGain, now, 0.02);

    // Mid/Side Spatial Widening (sideCoeff = 0.28 -> subtle psychoacoustic stereo widening)
    const spatialOn = !bitPerfectActive && cfg.spatialAudioEnabled;
    const sideMix = spatialOn ? 0.24 : 0;
    const directMix = spatialOn ? 1.12 : 1;
    const crossMix = -sideMix;
    this.spatialLL?.gain.setTargetAtTime(directMix, now, 0.025);
    this.spatialRR?.gain.setTargetAtTime(directMix, now, 0.025);
    this.spatialLR?.gain.setTargetAtTime(crossMix, now, 0.025);
    this.spatialRL?.gain.setTargetAtTime(crossMix, now, 0.025);

    // Loudness Normalization (with automatic Phone Speaker bypass)
    const onPhoneSpeaker =
      cfg.activeRouteType === 'phone-speaker' || cfg.activeRouteType === 'speaker';
    const normActive =
      !bitPerfectActive &&
      cfg.loudnessNormalization &&
      !(cfg.disableNormalizationOnSpeaker && onPhoneSpeaker);
    const normGain = normActive ? dbToLinear(cfg.loudnessGainDb) : 1;
    this.loudnessGainNode?.gain.setTargetAtTime(normGain, now, 0.05);
  }

  setCallbacks(callbacks: AudioEngineCallbacks) {
    this.callbacks = callbacks;
  }

  setDspConfig(partial: Partial<AudioEngineDspConfig>): void {
    this.dspConfig = {
      ...this.dspConfig,
      ...partial,
      eqGains: partial.eqGains ? migrateLegacyEqBands(partial.eqGains) : this.dspConfig.eqGains,
    };
    this.applyDspParametersToNodes();
  }

  getDspConfig(): AudioEngineDspConfig {
    return { ...this.dspConfig };
  }

  setSilenceIntervals(segments: SilenceSegment[]): void {
    this.silenceSegments = Array.isArray(segments) ? segments : [];
  }

  setTrackLoudnessLufs(integratedLufs: number | null | undefined): void {
    if (typeof integratedLufs !== 'number' || !Number.isFinite(integratedLufs) || integratedLufs < -70) {
      this.setDspConfig({ loudnessGainDb: 0 });
      return;
    }
    const delta = Math.max(-12, Math.min(8, -14 - integratedLufs));
    this.setDspConfig({ loudnessGainDb: delta });
  }

  async preloadTrack(src: string): Promise<void> {
    if (!src || this.preloadedUrls.has(src)) return;
    this.preloadedUrls.add(src);
    if (this.preloadedUrls.size > 8) {
      const oldest = this.preloadedUrls.values().next().value;
      if (oldest) this.preloadedUrls.delete(oldest);
    }
    try {
      const link = document.createElement('link');
      link.rel = 'prefetch';
      link.as = 'audio';
      link.href = src;
      document.head?.appendChild(link);
    } catch {
      // Ignore DOM prefetch failure
    }
  }

  async loadAndPlay(
    src: string,
    options: { isBlob?: boolean; crossfadeSeconds?: number; startTime?: number; autoplay?: boolean }
  ): Promise<void> {
    this.cancelSleepFadeOut(false);
    if (this.fadeTimer !== null) {
      window.clearInterval(this.fadeTimer);
      this.fadeTimer = null;
    }

    const crossfade = Math.min(12, Math.max(0, options.crossfadeSeconds || 0));
    const shouldCrossfade = crossfade > 0 && !this.primaryAudio.paused && this.primaryAudio.src;

    if (shouldCrossfade) {
      this.cleanupFadingDeck();
      const prevEl = this.primaryAudio;
      this.fadingAudio = prevEl;
      const startVol = prevEl.volume;

      // Preserve prevEl's MediaElementAudioSourceNode inside Web Audio graph while crossfading!
      let outgoingUsesWebAudio = false;
      if (this.graphConnected && this.sourceNode && this.fadingDeckGain && this.audioCtx) {
        try {
          this.sourceNode.disconnect();
          this.sourceNode.connect(this.fadingDeckGain);
          this.fadingSourceNode = this.sourceNode;
          this.sourceNode = null;
          this.fadingDeckGain.gain.setValueAtTime(1, this.audioCtx.currentTime);
          outgoingUsesWebAudio = true;
        } catch {
          outgoingUsesWebAudio = false;
        }
      }

      this.graphConnected = false;
      this.graphDisabledForCors = false;
      this.primaryAudio = this.createAudioElement(true);
      this.attachEvents(this.primaryAudio);
      this.primaryAudio.volume = this.targetVolume;

      if (this.primaryDeckGain && this.audioCtx) {
        this.primaryDeckGain.gain.setValueAtTime(0, this.audioCtx.currentTime);
      } else {
        this.primaryAudio.volume = 0;
      }

      const steps = Math.max(20, Math.round(crossfade * 25));
      const stepMs = Math.max(25, (crossfade * 1000) / steps);
      let step = 0;

      this.fadeTimer = window.setInterval(() => {
        step++;
        const progress = Math.min(1, step / steps);
        // Equal-power sinusoidal crossfade envelope
        const outGain = Math.cos((progress * Math.PI) / 2);
        const inGain = Math.sin((progress * Math.PI) / 2);

        if (this.audioCtx && this.fadingDeckGain && outgoingUsesWebAudio) {
          this.fadingDeckGain.gain.setTargetAtTime(Math.max(0, outGain), this.audioCtx.currentTime, 0.015);
        } else if (this.fadingAudio) {
          this.fadingAudio.volume = Math.max(0, startVol * outGain);
        }

        if (this.audioCtx && this.primaryDeckGain && this.graphConnected) {
          this.primaryDeckGain.gain.setTargetAtTime(Math.max(0, inGain), this.audioCtx.currentTime, 0.015);
          this.primaryAudio.volume = this.targetVolume;
        } else {
          this.primaryAudio.volume = Math.min(this.targetVolume, this.targetVolume * inGain);
        }

        if (progress >= 1) {
          if (this.fadeTimer !== null) window.clearInterval(this.fadeTimer);
          this.fadeTimer = null;
          if (this.audioCtx && this.primaryDeckGain) {
            this.primaryDeckGain.gain.setTargetAtTime(1, this.audioCtx.currentTime, 0.015);
          }
          if (!this.isSleepFadingOut) {
            this.primaryAudio.volume = this.targetVolume;
          }
          this.cleanupFadingDeck();
        }
      }, stepMs);
    } else {
      this.cleanupFadingDeck();
      this.primaryAudio.pause();
      if ((options.isBlob || src.startsWith('/')) && this.graphDisabledForCors) {
        this.graphDisabledForCors = false;
        this.teardownWebAudio();
        this.primaryAudio = this.createAudioElement(true);
        this.attachEvents(this.primaryAudio);
      }
      if (this.audioCtx && this.primaryDeckGain) {
        this.primaryDeckGain.gain.setValueAtTime(1, this.audioCtx.currentTime);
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

  /**
   * Smoothly ramps audio gain/volume down over up to 30s before Sleep Timer stops playback,
   * and restores targetVolume when paused.
   */
  updateSleepTimerFade(remainingMs: number, fadeEnabled: boolean): void {
    if (!fadeEnabled || remainingMs > 30_000) {
      if (this.isSleepFadingOut) {
        this.cancelSleepFadeOut(true);
      }
      return;
    }
    this.isSleepFadingOut = true;
    const ratio = Math.max(0.02, Math.min(1, remainingMs / 30_000));
    const fadedVol = this.targetVolume * ratio * ratio; // perceptual quadratic curve
    this.primaryAudio.volume = Math.max(0, Math.min(1, fadedVol));
    if (this.masterGainNode && this.audioCtx) {
      this.masterGainNode.gain.setTargetAtTime(Math.max(0.02, ratio * ratio), this.audioCtx.currentTime, 0.08);
    }
  }

  cancelSleepFadeOut(restoreVolume = true): void {
    if (this.sleepFadeTimer !== null) {
      window.clearInterval(this.sleepFadeTimer);
      this.sleepFadeTimer = null;
    }
    this.isSleepFadingOut = false;
    if (restoreVolume) {
      this.primaryAudio.volume = this.targetVolume;
      if (this.masterGainNode && this.audioCtx) {
        this.masterGainNode.gain.setTargetAtTime(1, this.audioCtx.currentTime, 0.03);
      }
    }
  }

  async play(): Promise<void> {
    this.cancelSleepFadeOut(true);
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
    this.cancelSleepFadeOut(true);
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
    this.cancelSleepFadeOut(true);
  }

  seek(seconds: number): void {
    if (!Number.isFinite(seconds)) return;
    const clamped = Math.max(0, Math.min(seconds, this.primaryAudio.duration || seconds));
    this.primaryAudio.currentTime = clamped;
  }

  setVolume(vol: number): void {
    this.targetVolume = Math.max(0, Math.min(1, vol));
    if (!this.isSleepFadingOut) {
      this.primaryAudio.volume = this.targetVolume;
    }
  }

  setPlaybackSpeed(rate: number): void {
    this.playbackRate = Math.max(0.5, Math.min(2.0, rate));
    this.primaryAudio.playbackRate = this.playbackRate;
  }

  setEqualizer(enabled: boolean, gains: number[], bassBoostDb: number): void {
    this.setDspConfig({
      eqEnabled: enabled,
      eqGains: migrateLegacyEqBands(gains),
      bassBoostDb: Math.max(0, Math.min(12, bassBoostDb)),
    });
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
    return this.audioCtx?.sampleRate || 48000;
  }

  async detectWebAudioCapabilities(
    activeDeviceName?: string,
    activeRouteType?: string
  ): Promise<AudioHardwareCapabilities> {
    let sampleRateHz = this.getSampleRateHz();
    let hasUsbDac = false;
    let usbDacName: string | undefined;

    try {
      if (typeof navigator !== 'undefined' && navigator.mediaDevices?.enumerateDevices) {
        const devices = await navigator.mediaDevices.enumerateDevices();
        const outputs = devices.filter((d) => d.kind === 'audiooutput');
        const usbOut = outputs.find((d) => /usb|dac|dongle|fiio|moondrop|chord|ifI|topping/i.test(d.label));
        if (usbOut && usbOut.label) {
          hasUsbDac = true;
          usbDacName = usbOut.label;
        }
      }
    } catch {
      // Enumerate permission not granted yet
    }

    if (this.audioCtx?.sampleRate) {
      sampleRateHz = this.audioCtx.sampleRate;
    }

    return {
      platform: 'web',
      engineName: 'Web Audio API',
      deviceName: activeDeviceName || 'System Output',
      routeType: activeRouteType || 'phone-speaker',
      sampleRateHz,
      activePrecision: 'float32',
      dspPrecision: 'float32',
      hardwarePrecisionLabel: 'OS mixer · 32-bit float internal DSP',
      supportsPcm16: false,
      supportsFloat32: true,
      hasUsbDac,
      usbDacName,
      usbDacPermissionGranted: hasUsbDac,
      supportsUsbDirectDriver: false,
      usbDirectDriverReason: 'Direct USB DAC driver access requires WaveChord for Android.',
      supportsAaudioExclusive: false,
      aaudioExclusiveReason: 'Exclusive hardware DAC mode is only supported on Android AAudio devices.',
      supportsAndroid14UsbBitPerfect: false,
      android14UsbReason: 'Android 14 USB bit-perfect mixer attributes require WaveChord for Android 14+.',
      systemEqualizerAvailable: false,
      systemEqualizerReason: "System equalizer panel is available on Android devices.",
      nativeSpatialAudioAvailable: false,
      nativeSpatialAudioEnabled: false,
      spatialAudioEngineLabel: 'Mid/Side stereo widening',
    };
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

interface OfflineBiquadCoeffs {
  b0: number;
  b1: number;
  b2: number;
  a1: number;
  a2: number;
}

function makePeakingCoeffs(freqHz: number, q: number, gainDb: number, sampleRate: number): OfflineBiquadCoeffs {
  if (Math.abs(gainDb) < 0.05 || sampleRate <= 0) return { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 };
  const a = Math.pow(10, gainDb / 40);
  const w0 = 2 * Math.PI * (Math.max(20, Math.min(sampleRate * 0.45, freqHz)) / sampleRate);
  const cosW0 = Math.cos(w0);
  const alpha = Math.sin(w0) / (2 * Math.max(0.2, q));
  const a0 = 1 + alpha / a;
  return {
    b0: (1 + alpha * a) / a0,
    b1: (-2 * cosW0) / a0,
    b2: (1 - alpha * a) / a0,
    a1: (-2 * cosW0) / a0,
    a2: (1 - alpha / a) / a0,
  };
}

function makeLowShelfCoeffs(freqHz: number, q: number, gainDb: number, sampleRate: number): OfflineBiquadCoeffs {
  if (Math.abs(gainDb) < 0.05 || sampleRate <= 0) return { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 };
  const a = Math.pow(10, gainDb / 40);
  const w0 = 2 * Math.PI * (Math.max(20, Math.min(sampleRate * 0.45, freqHz)) / sampleRate);
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * Math.max(0.3, q));
  const twoSqrtAAlpha = 2 * Math.sqrt(a) * alpha;
  const a0 = (a + 1) + (a - 1) * cosW0 + twoSqrtAAlpha;
  return {
    b0: (a * ((a + 1) - (a - 1) * cosW0 + twoSqrtAAlpha)) / a0,
    b1: (2 * a * ((a - 1) - (a + 1) * cosW0)) / a0,
    b2: (a * ((a + 1) - (a - 1) * cosW0 - twoSqrtAAlpha)) / a0,
    a1: (-2 * ((a - 1) + (a + 1) * cosW0)) / a0,
    a2: ((a + 1) + (a - 1) * cosW0 - twoSqrtAAlpha) / a0,
  };
}

function makeHighShelfCoeffs(freqHz: number, q: number, gainDb: number, sampleRate: number): OfflineBiquadCoeffs {
  if (Math.abs(gainDb) < 0.05 || sampleRate <= 0) return { b0: 1, b1: 0, b2: 0, a1: 0, a2: 0 };
  const a = Math.pow(10, gainDb / 40);
  const w0 = 2 * Math.PI * (Math.max(20, Math.min(sampleRate * 0.45, freqHz)) / sampleRate);
  const cosW0 = Math.cos(w0);
  const sinW0 = Math.sin(w0);
  const alpha = sinW0 / (2 * Math.max(0.3, q));
  const twoSqrtAAlpha = 2 * Math.sqrt(a) * alpha;
  const a0 = (a + 1) - (a - 1) * cosW0 + twoSqrtAAlpha;
  return {
    b0: (a * ((a + 1) + (a - 1) * cosW0 + twoSqrtAAlpha)) / a0,
    b1: (-2 * a * ((a - 1) + (a + 1) * cosW0)) / a0,
    b2: (a * ((a + 1) + (a - 1) * cosW0 - twoSqrtAAlpha)) / a0,
    a1: (2 * ((a - 1) - (a + 1) * cosW0)) / a0,
    a2: ((a + 1) - (a - 1) * cosW0 - twoSqrtAAlpha) / a0,
  };
}

function applyBiquadStereo(left: Float64Array, right: Float64Array, c: OfflineBiquadCoeffs): void {
  if (c.b0 === 1 && c.b1 === 0 && c.b2 === 0 && c.a1 === 0 && c.a2 === 0) return;
  let x1L = 0, x2L = 0, y1L = 0, y2L = 0;
  let x1R = 0, x2R = 0, y1R = 0, y2R = 0;
  for (let i = 0; i < left.length; i++) {
    const xL = left[i];
    const yL = c.b0 * xL + c.b1 * x1L + c.b2 * x2L - c.a1 * y1L - c.a2 * y2L;
    x2L = x1L; x1L = xL; y2L = y1L; y1L = yL;
    left[i] = yL;

    const xR = right[i];
    const yR = c.b0 * xR + c.b1 * x1R + c.b2 * x2R - c.a1 * y1R - c.a2 * y2R;
    x2R = x1R; x1R = xR; y2R = y1R; y1R = yR;
    right[i] = yR;
  }
}

/**
 * Reference DSP pipeline matching Web Audio (`WaveChordAudioEngine`) and Android
 * (`WaveChordDspAudioProcessor`) sample-by-sample so signal changes can be measured directly.
 */
export function processStereoBufferWithDsp(
  inputLeft: Float32Array,
  inputRight: Float32Array,
  sampleRate: number,
  partialConfig: Partial<AudioEngineDspConfig>
): { left: Float32Array; right: Float32Array } {
  const cfg: AudioEngineDspConfig = { ...DEFAULT_DSP_CONFIG, ...partialConfig };
  const n = Math.min(inputLeft.length, inputRight.length);
  const leftOut = new Float32Array(n);
  const rightOut = new Float32Array(n);

  if (cfg.bitPerfectMode !== 'off') {
    leftOut.set(inputLeft.subarray(0, n));
    rightOut.set(inputRight.subarray(0, n));
    return { left: leftOut, right: rightOut };
  }

  const left = new Float64Array(n);
  const right = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    left[i] = inputLeft[i];
    right[i] = inputRight[i];
  }

  const eqActive = cfg.eqEnabled;
  const isDynamic = eqActive && cfg.eqMode === 'dynamic';
  const isManual = eqActive && cfg.eqMode !== 'dynamic';
  const bands = migrateLegacyEqBands(cfg.eqGains);
  const dynSpec = computeDynamicToneFilterSpec(
    cfg.dynamicToneWarmth,
    cfg.dynamicToneMidrange,
    cfg.dynamicToneSpread
  );
  const bassDb = eqActive ? Math.max(0, Math.min(12, cfg.bassBoostDb)) : 0;

  let preampDb = 0;
  if (isManual) {
    preampDb = computeHeadroomPreampDb(bands, bassDb);
  } else if (isDynamic) {
    preampDb = computeHeadroomPreampDb(
      [dynSpec.lowShelfGainDb, dynSpec.midGainDb, dynSpec.highShelfGainDb],
      bassDb
    );
  }
  const preampLin = dbToLinear(preampDb);
  if (eqActive && preampLin !== 1) {
    for (let i = 0; i < n; i++) {
      left[i] *= preampLin;
      right[i] *= preampLin;
    }
  }

  if (isManual) {
    EQ_FREQUENCIES.forEach((freq, idx) => {
      const g = bands[idx] || 0;
      const coeffs =
        idx === 0
          ? makeLowShelfCoeffs(freq, 0.707, g, sampleRate)
          : idx === EQ_FREQUENCIES.length - 1
          ? makeHighShelfCoeffs(freq, 0.707, g, sampleRate)
          : makePeakingCoeffs(freq, 1.2, g, sampleRate);
      applyBiquadStereo(left, right, coeffs);
    });
  } else if (isDynamic) {
    applyBiquadStereo(left, right, makeLowShelfCoeffs(dynSpec.lowShelfFreqHz, dynSpec.lowShelfQ, dynSpec.lowShelfGainDb, sampleRate));
    applyBiquadStereo(left, right, makePeakingCoeffs(dynSpec.midFreqHz, dynSpec.midQ, dynSpec.midGainDb, sampleRate));
    applyBiquadStereo(left, right, makeHighShelfCoeffs(dynSpec.highShelfFreqHz, dynSpec.highShelfQ, dynSpec.highShelfGainDb, sampleRate));
  }

  if (bassDb > 0.05) {
    applyBiquadStereo(left, right, makeLowShelfCoeffs(95, 0.75, bassDb, sampleRate));
  }

  const { leftGain, rightGain } = eqActive
    ? computeStereoBalanceGains(cfg.stereoBalance)
    : { leftGain: 1, rightGain: 1 };

  const onPhoneSpeaker = cfg.activeRouteType === 'phone-speaker' || cfg.activeRouteType === 'speaker';
  const normActive = cfg.loudnessNormalization && !(cfg.disableNormalizationOnSpeaker && onPhoneSpeaker);
  const normGain = normActive ? dbToLinear(cfg.loudnessGainDb) : 1;

  for (let i = 0; i < n; i++) {
    let l = left[i] * leftGain;
    let r = right[i] * rightGain;
    if (cfg.spatialAudioEnabled) {
      const nextL = 1.12 * l - 0.24 * r;
      const nextR = 1.12 * r - 0.24 * l;
      l = nextL;
      r = nextR;
    }
    l *= normGain;
    r *= normGain;
    leftOut[i] = Math.abs(l) <= 0.85 ? l : Math.tanh(l) * 0.985;
    rightOut[i] = Math.abs(r) <= 0.85 ? r : Math.tanh(r) * 0.985;
  }

  return { left: leftOut, right: rightOut };
}
