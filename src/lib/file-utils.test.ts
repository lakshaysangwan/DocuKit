import { describe, expect, it } from 'vitest';
import { describeAccepted, unsupportedFileMessage } from './file-utils';

describe('describeAccepted', () => {
  it('names each format once, in order', () => {
    expect(describeAccepted(['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])).toBe('JPEG, PNG, WebP, HEIC');
  });
  it('names a PDF and a wildcard', () => {
    expect(describeAccepted(['application/pdf'])).toBe('PDF');
    expect(describeAccepted(['image/*'])).toBe('images');
  });
});

describe('unsupportedFileMessage', () => {
  it('says what the file was and what works', () => {
    expect(unsupportedFileMessage('a.gif', ['image/jpeg', 'image/png'])).toBe(
      '"a.gif" is not a supported file type. This tool opens JPEG, PNG.',
    );
  });
});
