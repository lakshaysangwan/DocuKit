import { describe, expect, it } from 'vitest';
import { OFFLINE_PART_MESSAGE, isConnectionFailure, plainFailure } from './offline-messages';

describe('offline messages', () => {
  it.each([
    'Failed to fetch dynamically imported module: https://docukit.uk/_astro/avif-abc.js',
    'Importing a module script failed.',
    'error loading dynamically imported module',
    'Worker error',
    'Load failed',
  ])('maps "%s" to the plain offline message', (raw) => {
    expect(isConnectionFailure(raw)).toBe(true);
    expect(plainFailure(raw)).toBe(OFFLINE_PART_MESSAGE);
  });

  it('leaves file problems alone', () => {
    expect(plainFailure('This PDF is damaged.')).toBe('This PDF is damaged.');
  });

  it('never shows developer wording', () => {
    expect(OFFLINE_PART_MESSAGE).not.toMatch(/module|worker|chunk/i);
  });
});
