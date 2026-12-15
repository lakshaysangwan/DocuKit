import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('heic-to/csp', () => {
  throw new Error('Failed to fetch dynamically imported module');
});

describe('decodeHeic when the decoder cannot be loaded', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('says in plain words that HEIC is not saved for offline use, when offline', async () => {
    vi.stubGlobal('navigator', { onLine: false });
    const { decodeHeic } = await import('./image-codec');
    const { HEIC_NOT_SAVED_MESSAGE } = await import('./offline-codecs');
    await expect(decodeHeic(new Blob(['x']))).rejects.toThrow(HEIC_NOT_SAVED_MESSAGE);
  });

  it('does not claim it is offline when it is online', async () => {
    vi.stubGlobal('navigator', { onLine: true });
    const { decodeHeic } = await import('./image-codec');
    const { HEIC_NOT_SAVED_MESSAGE } = await import('./offline-codecs');
    await expect(decodeHeic(new Blob(['x']))).rejects.not.toThrow(HEIC_NOT_SAVED_MESSAGE);
  });
});
