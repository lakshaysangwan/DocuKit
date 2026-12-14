import { statSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { FIXTURE } from '../fixtures/generate';
import { assertImage, expectDownload, uploadFiles } from '../helpers/harness';
import { drawBox } from '../helpers/black-out-image';
import { peekImageSize } from '../../../src/lib/image-codec';

/**
 * Blur and Black Out on a 12-megapixel photo: a phone photo is the normal input,
 * and on a slow computer it used to take over a minute and come out bigger than
 * it went in. What downloads is read: its bytes, its pixel size and its format.
 *
 * The page runs at a quarter of this computer's speed (Chrome only), as a low-end
 * laptop would, and the time is written to the test's annotations.
 */
const BUDGET_MS = 120_000;

const BIG = { x: 0.1, y: 0.1, width: 0.8, height: 0.8 };
const SMALL = { x: 0.4, y: 0.4, width: 0.2, height: 0.2 };
const CASES = [
  { mode: 'blur', box: BIG },
  { mode: 'pixelate', box: BIG },
  // Most of the grain is left, so the file's size is the encoder's doing, not the blur's.
  { mode: 'solid', box: SMALL },
] as const;

for (const { mode, box } of CASES) {
  test(`${mode} on a 12 MP JPEG: same pixel size, still a JPEG, no bigger than the original, at a quarter of the speed`, async ({ page, browserName }) => {
    test.setTimeout(300_000);
    await page.goto('/black-out-image');
    await uploadFiles(page, FIXTURE.jpgDetailed);
    await expect(page.getByTestId('overlay-layer')).toBeVisible({ timeout: 60_000 });
    await page.getByTestId(`mode-${mode}`).click();
    await drawBox(page, box);

    if (browserName === 'chromium') {
      const cdp = await page.context().newCDPSession(page);
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
    }
    const started = Date.now();
    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('download-button')).toBeVisible({ timeout: 240_000 });
    const ms = Date.now() - started;
    const { bytes, name } = await expectDownload(page, () => page.getByTestId('download-button').click(), { timeout: 90_000 });

    assertImage(bytes, 'jpeg');
    expect(name).toMatch(/\.jpg$/);
    expect(peekImageSize(new Uint8Array(bytes))).toEqual({ width: 4000, height: 3000 });
    const original = statSync(FIXTURE.jpgDetailed).size;
    test.info().annotations.push({ type: 'timing', description: `${mode}: ${ms} ms; ${original} -> ${bytes.byteLength} bytes` });
    console.log(`PERF ${browserName} ${mode}: ${ms} ms; original ${original} -> output ${bytes.byteLength} bytes`);
    // A quality of about 90 does not make the copy bigger than the photo it came from.
    expect(bytes.byteLength).toBeLessThanOrEqual(original);
    expect(ms).toBeLessThan(BUDGET_MS);
  });
}
