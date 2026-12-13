import {
  analyzeAudioBufferForAutomix,
  type AutomixModelWeights,
  type AutomixTrackAnalysis,
} from '../lib/automixAnalyzer';

export interface AutomixWorkerRequest {
  jobId: string;
  sampleRate: number;
  channels: ArrayBuffer[];
  weights: AutomixModelWeights;
}

export interface AutomixWorkerResponse {
  jobId: string;
  ok: boolean;
  analysis?: AutomixTrackAnalysis;
  error?: string;
}

self.onmessage = (event: MessageEvent<AutomixWorkerRequest>) => {
  const { jobId, sampleRate, channels, weights } = event.data;
  try {
    const floatChannels = channels.map((buf) => new Float32Array(buf));
    const analysis = analyzeAudioBufferForAutomix(floatChannels, sampleRate, weights);
    const response: AutomixWorkerResponse = {
      jobId,
      ok: true,
      analysis,
    };
    self.postMessage(response);
  } catch (err) {
    const response: AutomixWorkerResponse = {
      jobId,
      ok: false,
      error: err instanceof Error ? err.message : 'AutoMix analysis failed',
    };
    self.postMessage(response);
  }
};
