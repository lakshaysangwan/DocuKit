import type { WorkerRequest, WorkerResponse, ProgressMessage } from '../types/worker-messages';
import { supportsOffscreenCanvas } from '../lib/canvas-2d';

// Vite ?worker&url imports — ensures workers are compiled to JS at build time
import pdfWorkerUrl from './pdf-worker.ts?worker&url';
import pdfjsWorkerUrl from './pdfjs-worker.ts?worker&url';
import imageWorkerUrl from './image-worker.ts?worker&url';

export type WorkerModule = 'pdf' | 'pdfjs' | 'image';

export interface JobOptions {
  module: WorkerModule;
  message: WorkerRequest;
  transfer?: Transferable[];
  onProgress?: (msg: ProgressMessage) => void;
  signal?: AbortSignal;
}

interface WorkerEntry {
  worker: Worker;
  busy: boolean;
}

/**
 * A worker of one's own, for work that keeps state between messages — the
 * quality preview holds the visitor's PDF in it so that it is sent only once.
 * Messages are handled one at a time, in order. Aborting a job only stops
 * waiting for it: the worker is not stopped, since that would lose its state.
 * `close` ends the worker and everything it holds.
 */
export class WorkerSession {
  private readonly worker: Worker;
  private queue: Promise<unknown> = Promise.resolve();
  private closed = false;

  constructor(url: string) {
    this.worker = new Worker(url, { type: 'module' });
  }

  submit(message: WorkerRequest, transfer: Transferable[] = [], signal?: AbortSignal): Promise<WorkerResponse> {
    const aborted = () => new DOMException('Aborted', 'AbortError');
    const send = () =>
      new Promise<WorkerResponse>((resolve, reject) => {
        if (this.closed) return reject(new Error('This preview has ended.'));
        // Not sent at all when given up on while waiting its turn.
        if (signal?.aborted) return reject(aborted());
        const { port1, port2 } = new MessageChannel();
        const done = () => {
          this.worker.removeEventListener('message', onMessage);
          this.worker.removeEventListener('error', onError);
          port1.close();
        };
        const onMessage = (e: MessageEvent<WorkerResponse>) => { done(); resolve(e.data); };
        const onError = (e: ErrorEvent) => { done(); reject(new Error(e.message || 'Worker error')); };
        this.worker.addEventListener('message', onMessage);
        this.worker.addEventListener('error', onError);
        this.worker.postMessage({ ...message, progressPort: port2 }, [port2, ...transfer]);
      });
    const job = this.queue.then(send, send);
    this.queue = job.catch(() => {});
    if (!signal) return job;
    return new Promise((resolve, reject) => {
      if (signal.aborted) return reject(aborted());
      signal.addEventListener('abort', () => reject(aborted()), { once: true });
      job.then(resolve, reject);
    });
  }

  close(): void {
    if (this.closed) return;
    this.closed = true;
    this.worker.terminate();
  }
}

interface PendingJob {
  options: JobOptions;
  resolve: (response: WorkerResponse) => void;
  reject: (err: Error) => void;
}

const WORKER_URLS: Record<WorkerModule, string> = {
  pdf: pdfWorkerUrl,
  pdfjs: pdfjsWorkerUrl,
  image: imageWorkerUrl,
};

/**
 * Ops whose implementation needs a 2D drawing surface. A Web Worker without
 * `OffscreenCanvas` cannot draw at all, so on those browsers these run inline on
 * the main thread via the same functions the worker would have called.
 */
const CANVAS_OPS: ReadonlySet<string> = new Set(['compress-image', 'cover-image', 'resize-image', 'convert-image', 'compress-pdf']);

/**
 * Workers that are let finish an aborted job, and only then ended, instead of
 * being ended at once. The image worker decodes HEIC with libheif, which runs
 * in a worker of its own nested inside it, and Firefox crashes the whole tab
 * when a worker is terminated while a worker nested in it is busy (an idle one
 * is fine). Running a Convert or Compress while a HEIC preview was decoding
 * did exactly that. An image job is one image, so the leftover work is short;
 * the aborted job's caller is still answered at once, and the pool replaces
 * the worker for the next job.
 */
const FINISH_BEFORE_ENDING: ReadonlySet<WorkerModule> = new Set(['image']);

class WorkerPool {
  private pools = new Map<WorkerModule, WorkerEntry[]>();
  private queues = new Map<WorkerModule, PendingJob[]>();
  private readonly maxWorkers: number;

  constructor() {
    this.maxWorkers = typeof navigator !== 'undefined'
      ? Math.min(4, navigator.hardwareConcurrency || 2)
      : 2;
  }

  private getPool(module: WorkerModule): WorkerEntry[] {
    if (!this.pools.has(module)) {
      this.pools.set(module, []);
      this.queues.set(module, []);
    }
    return this.pools.get(module)!;
  }

  private getQueue(module: WorkerModule): PendingJob[] {
    this.getPool(module); // ensure initialized
    return this.queues.get(module)!;
  }

  private createWorker(module: WorkerModule): Worker {
    return new Worker(WORKER_URLS[module], { type: 'module' });
  }

  /** Drop a worker from its pool and terminate it. */
  private evict(module: WorkerModule, entry: WorkerEntry): void {
    const pool = this.getPool(module);
    const idx = pool.indexOf(entry);
    if (idx !== -1) pool.splice(idx, 1);
    try { entry.worker.terminate(); } catch { /* already gone */ }
  }

  private dispatch(module: WorkerModule, entry: WorkerEntry, job: PendingJob): void {
    entry.busy = true;
    const { options, resolve, reject } = job;

    // Set up progress channel
    const { port1, port2 } = new MessageChannel();

    if (options.onProgress) {
      port1.onmessage = (e: MessageEvent<ProgressMessage>) => {
        options.onProgress!(e.data);
      };
    }

    // Abort support
    let aborted = false;
    if (options.signal) {
      options.signal.addEventListener('abort', () => {
        aborted = true;
        // Otherwise ended by the message or error handler below, once idle.
        if (!FINISH_BEFORE_ENDING.has(module)) entry.worker.terminate();
        // Replace the terminated worker
        const pool = this.getPool(module);
        const idx = pool.indexOf(entry);
        if (idx !== -1) pool.splice(idx, 1);
        port1.close();
        reject(new DOMException('Aborted', 'AbortError'));
      }, { once: true });
    }

    entry.worker.onmessage = (e: MessageEvent<WorkerResponse>) => {
      if (aborted) {
        entry.worker.terminate();
        return;
      }
      port1.close();
      entry.busy = false;
      resolve(e.data);
      this.drainQueue(module);
    };

    entry.worker.onerror = (e) => {
      if (aborted) {
        entry.worker.terminate();
        return;
      }
      port1.close();
      entry.busy = false;
      // A worker that errors here has usually failed to LOAD (bad script, or a
      // policy refusal) rather than failed one job. It never becomes usable, so
      // leaving it in the pool means every later job routed to it fails the same
      // way. Evict it; the next submit builds a fresh one.
      this.evict(module, entry);
      reject(new Error(e.message || 'Worker error'));
      this.drainQueue(module);
    };

    const transfer: Transferable[] = [port2, ...(options.transfer ?? [])];
    const msgWithPort = { ...options.message, progressPort: port2 };
    entry.worker.postMessage(msgWithPort, transfer);
  }

  private drainQueue(module: WorkerModule): void {
    const queue = this.getQueue(module);
    if (queue.length === 0) return;

    const pool = this.getPool(module);
    let freeEntry = pool.find(e => !e.busy);

    if (!freeEntry && pool.length < this.maxWorkers) {
      const worker = this.createWorker(module);
      freeEntry = { worker, busy: false };
      pool.push(freeEntry);
    }

    if (freeEntry) {
      const job = queue.shift()!;
      this.dispatch(module, freeEntry, job);
    }
  }

  submit(options: JobOptions): Promise<WorkerResponse> {
    // No OffscreenCanvas means a Web Worker has no drawing surface at all, so
    // canvas-backed ops have to run inline instead of being dispatched.
    if (!supportsOffscreenCanvas && CANVAS_OPS.has(options.message.op)) {
      return this.runOnMainThread(options);
    }
    return new Promise((resolve, reject) => {
      const pool = this.getPool(options.module);
      const queue = this.getQueue(options.module);

      let freeEntry = pool.find(e => !e.busy);
      if (!freeEntry && pool.length < this.maxWorkers) {
        const worker = this.createWorker(options.module);
        freeEntry = { worker, busy: false };
        pool.push(freeEntry);
      }

      if (freeEntry) {
        this.dispatch(options.module, freeEntry, { options, resolve, reject });
      } else {
        // All workers busy — queue the job
        queue.push({ options, resolve, reject });
      }
    });
  }

  /**
   * Run a canvas-backed op on the main thread, for browsers with no
   * OffscreenCanvas. Deliberately calls the *same* functions as the worker so
   * the two paths cannot drift apart.
   */
  private async runOnMainThread(options: JobOptions): Promise<WorkerResponse> {
    const { message, signal } = options;
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    const sendProgress = (percent: number, label?: string) => options.onProgress?.({ percent, label });

    try {
      const { compressImage, convertImage, resizeImage } = await import('../lib/image-ops');
      let result: ArrayBuffer;
      if (message.op === 'compress-image') {
        const out = await compressImage(message.buffer, message.options, sendProgress);
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        return {
          status: 'success',
          result: out.buffer,
          stats: { originalSize: message.buffer.byteLength, outputSize: out.buffer.byteLength, image: out.stats },
        };
      } else if (message.op === 'cover-image') {
        const { coverBytes } = await import('../lib/black-out-image');
        const { bytes, ...cover } = await coverBytes(message.buffer, message.boxes, sendProgress);
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        return {
          status: 'success',
          result: bytes,
          stats: { originalSize: message.buffer.byteLength, outputSize: bytes.byteLength, cover },
        };
      } else if (message.op === 'resize-image') {
        result = await resizeImage(message.buffer, message.mimeType, message.options, sendProgress);
      } else if (message.op === 'convert-image') {
        const out = await convertImage(message.buffer, message.options, sendProgress);
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        return {
          status: 'success',
          result: out.buffer,
          stats: { originalSize: message.buffer.byteLength, outputSize: out.buffer.byteLength, convert: out.stats },
        };
      } else if (message.op === 'compress-pdf') {
        const { compressPdf } = await import('../lib/pdf-compress');
        const out = await compressPdf(message.buffer, message.options, sendProgress);
        if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
        return {
          status: 'success',
          result: out.buffer,
          stats: {
            originalSize: message.buffer.byteLength,
            outputSize: out.buffer.byteLength,
            imagesTotal: out.imagesTotal,
            imagesRecompressed: out.imagesRecompressed,
            imagesMerged: out.imagesMerged,
            applied: out.applied,
            images: out.images,
            returnedOriginal: out.returnedOriginal,
          },
        };
      } else {
        return { status: 'error', message: `Operation "${message.op}" has no main-thread fallback` };
      }
      if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
      return { status: 'success', result };
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') throw err;
      return { status: 'error', message: err instanceof Error ? err.message : String(err) };
    }
  }

  /** A dedicated worker, outside the pool, that keeps its state between jobs. */
  openSession(module: WorkerModule): WorkerSession {
    return new WorkerSession(WORKER_URLS[module]);
  }

  /** Terminate all workers (e.g., on page unload) */
  terminate(): void {
    for (const pool of this.pools.values()) {
      for (const entry of pool) {
        entry.worker.terminate();
      }
    }
    this.pools.clear();
    this.queues.clear();
  }
}

// Singleton — shared across all tool islands
export const workerPool = typeof window !== 'undefined' ? new WorkerPool() : null;

/** Convenience wrapper: submit a job and return a typed success result */
export async function runWorkerJob<T extends WorkerResponse>(
  options: JobOptions
): Promise<T> {
  if (!workerPool) throw new Error('Worker pool not available (SSR)');
  const response = await workerPool.submit(options);
  if (response.status === 'error') {
    throw new Error(response.message);
  }
  return response as T;
}
