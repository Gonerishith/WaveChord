import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import {
  DEFAULT_AUTOMIX_MODEL_WEIGHTS,
  type AutomixModelWeights,
} from './automixAnalyzer';

export type AutomixModelStatus =
  | 'not_downloaded'
  | 'downloading'
  | 'downloaded'
  | 'failed';

export interface AutomixModelState {
  status: AutomixModelStatus;
  progressPct: number;
  downloadedBytes: number;
  totalBytes: number | null;
  storedSizeBytes: number;
  sha256: string | null;
  downloadedAt: number | null;
  errorMessage: string | null;
}

interface AutomixModelDB extends DBSchema {
  modelFiles: {
    key: string;
    value: {
      id: string;
      weights: AutomixModelWeights;
      rawJson: string;
      sizeBytes: number;
      sha256: string;
      downloadedAt: number;
    };
  };
}

const MODEL_STORE_KEY = 'automix_signal_model_v1';
let dbPromise: Promise<IDBPDatabase<AutomixModelDB>> | null = null;

function getModelDb(): Promise<IDBPDatabase<AutomixModelDB>> {
  if (!dbPromise) {
    dbPromise = openDB<AutomixModelDB>('wavechord-automix-v1', 1, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('modelFiles')) {
          db.createObjectStore('modelFiles', { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
}

export function formatStorageBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb < 10 ? kb.toFixed(1) : Math.round(kb)} KB`;
  const mb = kb / 1024;
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`;
}

async function computeSha256Hex(bytes: Uint8Array): Promise<string | null> {
  if (typeof crypto === 'undefined' || !crypto.subtle?.digest) return null;
  try {
    const bufferCopy = new Uint8Array(bytes).buffer;
    const digest = await crypto.subtle.digest('SHA-256', bufferCopy);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return null;
  }
}

class AutomixModelManager {
  private state: AutomixModelState = {
    status: 'not_downloaded',
    progressPct: 0,
    downloadedBytes: 0,
    totalBytes: null,
    storedSizeBytes: 0,
    sha256: null,
    downloadedAt: null,
    errorMessage: null,
  };
  private cachedWeights: AutomixModelWeights | null = null;
  private listeners = new Set<(state: AutomixModelState) => void>();
  private abortController: AbortController | null = null;
  private initialized = false;

  subscribe(listener: (state: AutomixModelState) => void): () => void {
    this.listeners.add(listener);
    listener(this.state);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(next: AutomixModelState) {
    this.state = next;
    for (const listener of this.listeners) {
      listener(next);
    }
  }

  getState(): AutomixModelState {
    return this.state;
  }

  getWeights(): AutomixModelWeights | null {
    return this.cachedWeights;
  }

  async init(): Promise<AutomixModelState> {
    if (this.initialized) return this.state;
    this.initialized = true;
    try {
      const db = await getModelDb();
      const record = await db.get('modelFiles', MODEL_STORE_KEY);
      if (record && record.weights && record.sizeBytes > 0) {
        this.cachedWeights = record.weights;
        this.emit({
          status: 'downloaded',
          progressPct: 100,
          downloadedBytes: record.sizeBytes,
          totalBytes: record.sizeBytes,
          storedSizeBytes: record.sizeBytes,
          sha256: record.sha256,
          downloadedAt: record.downloadedAt,
          errorMessage: null,
        });
      }
    } catch {
      // IndexedDB unavailable in restricted environments
    }
    return this.state;
  }

  async downloadModel(): Promise<AutomixModelState> {
    if (this.state.status === 'downloading') return this.state;

    this.abortController?.abort();
    const controller = new AbortController();
    this.abortController = controller;

    this.emit({
      status: 'downloading',
      progressPct: 0,
      downloadedBytes: 0,
      totalBytes: null,
      storedSizeBytes: 0,
      sha256: null,
      downloadedAt: null,
      errorMessage: null,
    });

    try {
      const response = await fetch('/api/automix/model', {
        signal: controller.signal,
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new Error(`Server returned HTTP ${response.status}`);
      }

      const contentLengthHeader = response.headers.get('content-length');
      const totalBytes = contentLengthHeader ? Number(contentLengthHeader) : null;
      const expectedSha256 = response.headers.get('x-wavechord-sha256');

      let bytes: Uint8Array;
      if (response.body && typeof response.body.getReader === 'function') {
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let received = 0;

        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value);
            received += value.byteLength;
            const pct =
              totalBytes && totalBytes > 0
                ? Math.min(99, Math.round((received / totalBytes) * 100))
                : Math.min(95, Math.round(received / 2048));
            this.emit({
              ...this.state,
              status: 'downloading',
              downloadedBytes: received,
              totalBytes,
              progressPct: pct,
            });
          }
        }

        bytes = new Uint8Array(received);
        let offset = 0;
        for (const chunk of chunks) {
          bytes.set(chunk, offset);
          offset += chunk.byteLength;
        }
      } else {
        const ab = await response.arrayBuffer();
        bytes = new Uint8Array(ab);
      }

      const actualSha = await computeSha256Hex(bytes);
      if (expectedSha256 && actualSha && expectedSha256 !== actualSha) {
        throw new Error('Model checksum verification failed.');
      }

      const rawJson = new TextDecoder().decode(bytes);
      const parsed = JSON.parse(rawJson) as Partial<AutomixModelWeights>;
      if (
        !parsed ||
        typeof parsed.version !== 'number' ||
        !Array.isArray(parsed.onsetSubbandWeights) ||
        parsed.onsetSubbandWeights.length < 4
      ) {
        throw new Error('Downloaded signal model payload failed validation.');
      }

      const validatedWeights: AutomixModelWeights = {
        version: parsed.version,
        sha256: actualSha || undefined,
        onsetSubbandWeights: parsed.onsetSubbandWeights.slice(0, 4).map(Number),
        bpmRange: parsed.bpmRange || DEFAULT_AUTOMIX_MODEL_WEIGHTS.bpmRange,
        silenceThresholdDbfs:
          typeof parsed.silenceThresholdDbfs === 'number'
            ? parsed.silenceThresholdDbfs
            : DEFAULT_AUTOMIX_MODEL_WEIGHTS.silenceThresholdDbfs,
        targetLufs:
          typeof parsed.targetLufs === 'number'
            ? parsed.targetLufs
            : DEFAULT_AUTOMIX_MODEL_WEIGHTS.targetLufs,
      };

      const storedSizeBytes = bytes.byteLength;
      const downloadedAt = Date.now();
      const db = await getModelDb();
      await db.put('modelFiles', {
        id: MODEL_STORE_KEY,
        weights: validatedWeights,
        rawJson,
        sizeBytes: storedSizeBytes,
        sha256: actualSha || 'verified',
        downloadedAt,
      });

      this.cachedWeights = validatedWeights;
      this.abortController = null;
      const doneState: AutomixModelState = {
        status: 'downloaded',
        progressPct: 100,
        downloadedBytes: storedSizeBytes,
        totalBytes: storedSizeBytes,
        storedSizeBytes,
        sha256: actualSha || null,
        downloadedAt,
        errorMessage: null,
      };
      this.emit(doneState);
      return doneState;
    } catch (err) {
      this.abortController = null;
      if (err instanceof Error && err.name === 'AbortError') {
        const cancelledState: AutomixModelState = {
          status: 'not_downloaded',
          progressPct: 0,
          downloadedBytes: 0,
          totalBytes: null,
          storedSizeBytes: 0,
          sha256: null,
          downloadedAt: null,
          errorMessage: null,
        };
        this.emit(cancelledState);
        return cancelledState;
      }
      const failedState: AutomixModelState = {
        status: 'failed',
        progressPct: 0,
        downloadedBytes: 0,
        totalBytes: null,
        storedSizeBytes: 0,
        sha256: null,
        downloadedAt: null,
        errorMessage: err instanceof Error ? err.message : 'Unable to download AutoMix model.',
      };
      this.emit(failedState);
      return failedState;
    }
  }

  cancelDownload(): void {
    if (this.abortController) {
      this.abortController.abort();
      this.abortController = null;
    }
  }

  async deleteModel(): Promise<AutomixModelState> {
    this.cancelDownload();
    this.cachedWeights = null;
    try {
      const db = await getModelDb();
      await db.delete('modelFiles', MODEL_STORE_KEY);
    } catch {
      // Ignore cleanup failure
    }
    const cleared: AutomixModelState = {
      status: 'not_downloaded',
      progressPct: 0,
      downloadedBytes: 0,
      totalBytes: null,
      storedSizeBytes: 0,
      sha256: null,
      downloadedAt: null,
      errorMessage: null,
    };
    this.emit(cleared);
    return cleared;
  }
}

export const automixModelManager = new AutomixModelManager();
