/// <reference lib="webworker" />
/**
 * Encodes pixels to PNG / JPEG / WebP / AVIF off the main thread, so a page of
 * PDF to Image can be encoded while the next one is being drawn, and the page
 * never freezes while a big image is compressed. Pixels in, file bytes out.
 */
import { encodeImageData, type ImageFormat } from '../lib/image-codec';

export interface EncodeRequest {
  id: number;
  width: number;
  height: number;
  buffer: ArrayBuffer;
  format: ImageFormat;
  quality: number;
  fastJpeg: boolean;
}

export type EncodeResponse = { id: number; ok: true; buffer: ArrayBuffer } | { id: number; ok: false; error: string };

self.onmessage = async (e: MessageEvent<EncodeRequest>) => {
  const { id, width, height, buffer, format, quality, fastJpeg } = e.data;
  try {
    const data = new ImageData(new Uint8ClampedArray(buffer), width, height);
    const out = await encodeImageData(data, format, quality, { fastJpeg });
    self.postMessage({ id, ok: true, buffer: out } satisfies EncodeResponse, [out]);
  } catch (err) {
    self.postMessage({ id, ok: false, error: err instanceof Error ? err.message : String(err) } satisfies EncodeResponse);
  }
};
