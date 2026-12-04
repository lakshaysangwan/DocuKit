import { toast } from 'sonner';
import { peekBlobSize } from '@/lib/image-codec';
import { classifyPhotoSize, largePhotoBusyMessage } from '@/lib/large-photo';

/** Long enough to read, even when the photo opens quickly. */
const MIN_VISIBLE_MS = 2000;

/**
 * For a large photo, show "Large photo (48 MP) — this may take a little
 * while…" until the work is over. Returns the function to call then (always
 * safe to call, a no-op for ordinary photos).
 */
export async function noticeLargePhoto(file: Blob): Promise<() => void> {
  const size = await peekBlobSize(file).catch(() => null);
  if (!size || classifyPhotoSize(size.width, size.height, Infinity) === 'ok') return () => {};
  const id = toast.loading(largePhotoBusyMessage(size.width, size.height), { duration: Infinity });
  const shownAt = Date.now();
  return () => setTimeout(() => toast.dismiss(id), Math.max(0, MIN_VISIBLE_MS - (Date.now() - shownAt)));
}
