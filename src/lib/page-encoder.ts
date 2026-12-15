import { encodeImageData, type ImageFormat } from './image-codec';
import type { EncodeRequest, EncodeResponse } from '../workers/encode-worker';

/**
 * Encodes images in a worker of its own, one after another. Where workers are
 * not available the pixels are encoded on the main thread instead. `close`
 * ends the worker.
 */
export class PageEncoder {
  private worker: Worker | null = null;
  private nextId = 1;
  private readonly waiting = new Map<number, { resolve: (b: ArrayBuffer) => void; reject: (e: Error) => void }>();

  private start(): Worker {
    const worker = new Worker(new URL('../workers/encode-worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<EncodeResponse>) => {
      const job = this.waiting.get(e.data.id);
      if (!job) return;
      this.waiting.delete(e.data.id);
      if (e.data.ok) job.resolve(e.data.buffer);
      else job.reject(new Error(e.data.error));
    };
    worker.onerror = (e) => {
      const err = new Error(e.message || 'The image encoder stopped unexpectedly.');
      for (const job of this.waiting.values()) job.reject(err);
      this.waiting.clear();
      worker.terminate();
      if (this.worker === worker) this.worker = null;
    };
    return worker;
  }

  /** `data`'s pixels are handed to the worker (moved, not copied) and cannot be used afterwards. */
  async encode(data: ImageData, format: ImageFormat, quality: number): Promise<ArrayBuffer> {
    if (typeof Worker === 'undefined') return encodeImageData(data, format, quality, { fastJpeg: true });
    this.worker ??= this.start();
    const id = this.nextId++;
    const buffer = data.data.buffer as ArrayBuffer;
    const request: EncodeRequest = { id, width: data.width, height: data.height, buffer, format, quality, fastJpeg: true };
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.worker!.postMessage(request, [buffer]);
    });
  }

  close(): void {
    this.worker?.terminate();
    this.worker = null;
    for (const job of this.waiting.values()) job.reject(new DOMException('Cancelled', 'AbortError'));
    this.waiting.clear();
  }
}
