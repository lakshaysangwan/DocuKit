import { describe, expect, it } from 'vitest';
import { zipCompressionFor } from './zip-compression';

describe('zipCompressionFor', () => {
  it.each(['page-1.png', 'a.JPG', 'b.jpeg', 'c.webp', 'd.avif', 'e.heic', 'x.y.PNG'])('stores %s', (name) => {
    expect(zipCompressionFor(name)).toBe('STORE');
  });
  it.each(['doc.pdf', 'notes.txt', 'logo.svg', 'raw.bmp', 'noextension', 'png', 'archive.tar'])('deflates %s', (name) => {
    expect(zipCompressionFor(name)).toBe('DEFLATE');
  });
});
