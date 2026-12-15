import { describe, expect, it } from 'vitest';
import { baseNameOf, renamedWithExtension, suffixedName } from './output-name';

describe('suffixedName', () => {
  it('adds one suffix to a plain name', () => {
    expect(suffixedName('contract.pdf', 'redacted', 'pdf')).toBe('contract-redacted.pdf');
    expect(suffixedName('My Report.PDF', 'compressed', 'pdf')).toBe('My Report-compressed.pdf');
  });

  it('replaces the previous tool suffix instead of stacking', () => {
    expect(suffixedName('contract-redacted.pdf', 'compressed', 'pdf')).toBe('contract-compressed.pdf');
    expect(suffixedName('contract-redacted-numbered-compressed.pdf', 'protected', 'pdf')).toBe('contract-protected.pdf');
  });

  it('never repeats a suffix', () => {
    expect(suffixedName('contract-signed.pdf', 'signed', 'pdf')).toBe('contract-signed.pdf');
    expect(suffixedName('contract-signed-signed.pdf', 'clean', 'pdf')).toBe('contract-clean.pdf');
  });

  it('keeps a name that merely contains a suffix word', () => {
    expect(suffixedName('clean.pdf', 'signed', 'pdf')).toBe('clean-signed.pdf');
    expect(suffixedName('cleanroom-plan.pdf', 'signed', 'pdf')).toBe('cleanroom-plan-signed.pdf');
  });

  it('handles image names, sizes and a missing name', () => {
    expect(suffixedName('IMG_5530-covered-clean-1200x1600.jpg', 'compressed', 'webp', 'image')).toBe('IMG_5530-compressed.webp');
    expect(suffixedName('.png', '1x1', 'png', 'image')).toBe('image-1x1.png');
    expect(suffixedName('logo.final.png', '64x64', 'png', 'image')).toBe('logo.final-64x64.png');
  });
});

describe('baseNameOf / renamedWithExtension', () => {
  it('gives the visitor\'s own base name', () => {
    expect(baseNameOf('contract-redacted-compressed.pdf')).toBe('contract');
    expect(baseNameOf('C:\\docs\\scan_part3.pdf')).toBe('scan');
    expect(baseNameOf('-clean.pdf')).toBe('-clean');
  });
  it('swaps the extension for Merge and Image to PDF', () => {
    expect(renamedWithExtension('IMG_5530-clean.jpg', 'pdf')).toBe('IMG_5530.pdf');
    expect(suffixedName('first.pdf', 'merged', 'pdf')).toBe('first-merged.pdf');
  });
});

describe('a name that already says the step is not stacked', () => {
  it('signature.png and locked.jpg', () => {
    expect(suffixedName('signature.png', 'signature', 'png', 'signature')).toBe('signature.png');
    expect(suffixedName('Signature.PNG', 'signature', 'png', 'signature')).toBe('Signature.png');
    expect(suffixedName('maria-signature.jpg', 'signature', 'png', 'signature')).toBe('maria-signature.png');
    expect(suffixedName('locked.jpg', 'locked', 'html', 'image')).toBe('locked.html');
    expect(suffixedName('photo.jpg', 'signature', 'png', 'signature')).toBe('photo-signature.png');
  });
});

describe('the tools use the rule', () => {
  it('names image and split outputs without stacking', async () => {
    const { outputFileName } = await import('./compress-image');
    const { lockedFileName } = await import('./lock-image');
    const { resizedFileName } = await import('./resize-image');
    const { cleanFileName } = await import('./strip-photo-metadata');
    const { baseNameOf: splitBase } = await import('./split-plan');
    expect(outputFileName('IMG_5530-covered-clean.jpg', 'image/webp')).toBe('IMG_5530-compressed.webp');
    expect(lockedFileName('IMG_5530-covered-clean-1200x1600-compressed.jpg')).toBe('IMG_5530-locked.html');
    expect(resizedFileName('a-1200x800.png', 600, 400, 'image/png')).toBe('a-600x400.png');
    expect(cleanFileName('a-clean.jpg', 'image/jpeg')).toBe('a-clean.jpg');
    expect(splitBase('contract-redacted-compressed.pdf')).toBe('contract');
  });
});
