import type { AutomixPerformanceMode } from '../types/music';
import { getAutomixThreadCount } from './audioPresets';
import {
  analyzeAudioBufferForAutomix,
  DEFAULT_AUTOMIX_MODEL_WEIGHTS,
  type AutomixTrackAnalysis,
} from './automixAnalyzer';
import { automixModelManager } from './automixModelManager';
import type { AutomixWorkerResponse } from '../workers/automixWorker';

interface PendingJob {
  id: string;
  trackKey: string;
  audioUrl: string;
  signal?: AbortSignal;
  resolve: (analysis: AutomixTrackAnalysis | null) => void;
}

/**
 * Coordinates background AutoMix signal analysis with an explicit worker pool
 * strictly capped by AutomixPerformanceMode:
 *  - efficient -> 1 thread
 *  - balanced -> 2 threads
 *  - performance -> 4 threads
 */
class WaveChordAutomixEngine {
  private performanceMode: AutomixPerformanceMode = 'balanced';
  private cache = new Map<string, AutomixTrackAnalysis>();
  private inFlight = new Map<string, Promise<AutomixTrackAnalysis | null>>();
  private queue: PendingJob[] = [];
  private activeCount = 0;
  private decodeCtx: AudioContext | null = null;

  setPerformanceMode(mode: AutomixPerformanceMode): void {
    this.performanceMode = mode;
    this.pumpQueue();
  }

  getMaxWorkers(): number {
    return getAutomixThreadCount(this.performanceMode);
  }

  getActiveWorkerCount(): number {
    return this.activeCount;
  }

  getCachedAnalysis(trackKey: string): AutomixTrackAnalysis | null {
    return this.cache.get(trackKey) || null;
  }

  analyzeTrack(
    trackKey: string,
    audioUrl: string,
    signal?: AbortSignal
  ): Promise<AutomixTrackAnalysis | null> {
    if (!trackKey || !audioUrl || signal?.aborted) return Promise.resolve(null);
    const cached = this.cache.get(trackKey);
    if (cached) return Promise.resolve(cached);

    const existing = this.inFlight.get(trackKey);
    if (existing) return existing;

    const promise = new Promise<AutomixTrackAnalysis | null>((resolve) => {
      this.queue.push({
        id: `${Date.now()}_${Math.random().toString(36).slice(2)}`,
        trackKey,
        audioUrl,
        signal,
        resolve,
      });
      this.pumpQueue();
    }).finally(() => {
      this.inFlight.delete(trackKey);
    });

    this.inFlight.set(trackKey, promise);
    return promise;
  }

  private pumpQueue() {
    const maxWorkers = this.getMaxWorkers();
    while (this.activeCount < maxWorkers && this.queue.length > 0) {
      const job = this.queue.shift()!;
      this.activeCount++;
      this.executeJob(job)
        .then((res) => {
          if (res) this.cache.set(job.trackKey, res);
          job.resolve(res);
        })
        .catch(() => {
          job.resolve(null);
        })
        .finally(() => {
          this.activeCount = Math.max(0, this.activeCount - 1);
          this.pumpQueue();
        });
    }
  }

  private getDecodeAudioContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.decodeCtx) {
      try {
        this.decodeCtx = new AudioCtx();
      } catch {
        return null;
      }
    }
    return this.decodeCtx;
  }

  private async executeJob(job: PendingJob): Promise<AutomixTrackAnalysis | null> {
    if (typeof fetch === 'undefined' || job.signal?.aborted) return null;
    // Skip opaque external streams unless blob/same-origin/CORS-friendly
    try {
      const res = await fetch(job.audioUrl, { mode: 'cors', signal: job.signal });
      if (!res.ok) return null;
      const contentType = res.headers.get('content-type') || '';
      if (contentType && !contentType.includes('audio') && !contentType.includes('octet-stream') && !contentType.includes('mp4')) {
        return null;
      }
      // Limit memory footprint during background analysis to 45 MB per file
      const buf = await res.arrayBuffer();
      if (buf.byteLength === 0 || buf.byteLength > 45 * 1024 * 1024) return null;

      const ctx = this.getDecodeAudioContext();
      if (!ctx) return null;

      const decoded = await ctx.decodeAudioData(buf.slice(0));
      const channels: Float32Array[] = [];
      for (let c = 0; c < Math.min(2, decoded.numberOfChannels); c++) {
        channels.push(new Float32Array(decoded.getChannelData(c)));
      }

      const weights = automixModelManager.getWeights() || DEFAULT_AUTOMIX_MODEL_WEIGHTS;
      return await this.runWorkerOrInline(job.id, decoded.sampleRate, channels, weights);
    } catch {
      return null;
    }
  }

  private runWorkerOrInline(
    jobId: string,
    sampleRate: number,
    channels: Float32Array[],
    weights = DEFAULT_AUTOMIX_MODEL_WEIGHTS
  ): Promise<AutomixTrackAnalysis | null> {
    if (typeof Worker !== 'undefined') {
      try {
        const worker = new Worker(new URL('../workers/automixWorker.ts', import.meta.url), {
          type: 'module',
        });
        return new Promise((resolve) => {
          const timeout = window.setTimeout(() => {
            worker.terminate();
            resolve(null);
          }, 15_000);

          worker.onmessage = (e: MessageEvent<AutomixWorkerResponse>) => {
            window.clearTimeout(timeout);
            worker.terminate();
            resolve(e.data?.ok && e.data.analysis ? e.data.analysis : null);
          };

          worker.onerror = () => {
            window.clearTimeout(timeout);
            worker.terminate();
            resolve(analyzeAudioBufferForAutomix(channels, sampleRate, weights));
          };

          const transferBuffers = channels.map((c) => c.buffer);
          worker.postMessage({ jobId, sampleRate, channels: transferBuffers, weights }, transferBuffers);
        });
      } catch {
        // Fallback cleanly to inline analysis if Worker construction is blocked
      }
    }
    return Promise.resolve(analyzeAudioBufferForAutomix(channels, sampleRate, weights));
  }
}

export const automixEngine = new WaveChordAutomixEngine();
