/**
 * Files whose bytes are already compressed: deflating them again costs a lot of
 * CPU (minutes for a few hundred page images) and saves almost nothing, so a ZIP
 * stores them as they are. Everything else (PDF, text, SVG, BMP …) is deflated.
 */
const ALREADY_COMPRESSED = new Set(['png', 'jpg', 'jpeg', 'webp', 'avif', 'heic', 'heif', 'gif', 'zip', 'mp3', 'mp4', 'webm']);

export type ZipCompression = 'STORE' | 'DEFLATE';

export function zipCompressionFor(fileName: string): ZipCompression {
  const dot = fileName.lastIndexOf('.');
  const ext = dot < 0 ? '' : fileName.slice(dot + 1).toLowerCase();
  return ALREADY_COMPRESSED.has(ext) ? 'STORE' : 'DEFLATE';
}
