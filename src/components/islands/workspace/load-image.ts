import { toast } from 'sonner';
import { decodeToBitmap, ImageTooLargeError } from '@/lib/image-codec';
import { noticeLargePhoto } from './large-photo-notice';
import { canvasToBlob, createCanvas2D } from '@/lib/canvas-2d';

/**
 * A URL an `<img>` can show for compressed bytes. Normally the bytes
 * themselves; where the browser cannot display the format (AVIF in some
 * engines) a PNG of the same pixels, decoded by the AVIF codec, so the
 * comparison still shows what the file holds. The caller revokes it.
 */
export async function displayUrlFor(blob: Blob): Promise<string> {
  try {
    const bitmap = await createImageBitmap(blob);
    bitmap.close();
    return URL.createObjectURL(blob);
  } catch {
    if (blob.type === 'image/avif') {
      const { decode } = await import('@jsquash/avif');
      const data = await decode(await blob.arrayBuffer());
      if (data) {
        const { canvas, ctx } = createCanvas2D(data.width, data.height);
        ctx.putImageData(data, 0, 0);
        return URL.createObjectURL(await canvasToBlob(canvas, 'image/png'));
      }
    }
    return URL.createObjectURL(blob);
  }
}

export interface LoadedImage {
  /** Something an `<img>` can show: the file itself, or a PNG of it when the browser cannot show the file. */
  url: string;
  width: number;
  height: number;
}

/**
 * Read an image for display: its pixel size (as shown, EXIF orientation
 * applied), and a URL to show it by. Most files are shown as they are. A HEIC
 * or AVIF the browser cannot decode goes through its codec (as the image tools
 * do) and is shown as a PNG of its pixels.
 *
 * The caller revokes `url`.
 */
export async function loadImage(file: File, opts: { allowHuge?: boolean } = {}): Promise<LoadedImage> {
  const done = await noticeLargePhoto(file);
  try {
    return await readImage(file, opts);
  } catch (err) {
    if (err instanceof ImageTooLargeError) toast.error(`${file.name}: ${err.message}`, { duration: 10000 });
    throw err;
  } finally {
    done();
  }
}

async function readImage(file: File, opts: { allowHuge?: boolean }): Promise<LoadedImage> {
  try {
    const bitmap = await createImageBitmap(file);
    const out = { url: URL.createObjectURL(file), width: bitmap.width, height: bitmap.height };
    bitmap.close();
    return out;
  } catch (err) {
    if (err instanceof ImageTooLargeError) throw err;
    const bitmap = await decodeToBitmap(file, opts);
    const { canvas, ctx } = createCanvas2D(bitmap.width, bitmap.height);
    ctx.drawImage(bitmap, 0, 0);
    const out = { width: bitmap.width, height: bitmap.height };
    bitmap.close();
    const png = await canvasToBlob(canvas, 'image/png');
    return { ...out, url: URL.createObjectURL(png) };
  }
}
