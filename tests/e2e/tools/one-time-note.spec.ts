import { test, expect, type Page } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { FIXTURE } from '../fixtures/generate';
import { PageDiagnostics, expectImageRendered } from '../helpers/harness';
import {
  createLink,
  decryptPasswordUpload,
  decryptUpload,
  linkSecrets,
  openNote,
  plantLink,
  routeNotePages,
  routeViewPages,
  stubViewOnceApi,
} from '../helpers/view-once';

/**
 * One-Time Note shares the encryption, the server function and the API of
 * View-Once Image; what is new is the text type inside the ciphertext and the
 * /note/ recipient page. As in view-once-image.spec.ts the suite runs against a
 * static build and must never call the production API, so /api/view-once is
 * stubbed in the browser context and every request it receives is recorded.
 */
const NOTE = 'Door code: 4821 — "second floor" <b>not bold</b>\nline two é 🔒';
const PASSWORD = 'plum-harbour-7-lantern';
const UUID_IN_LINK = /\/note\/[0-9a-f-]{36}#/;

async function openLink(page: Page, link: string) {
  await page.goto(link);
  await expect(page.getByTestId('view-once-ready')).toBeVisible();
}

test.describe('One-Time Note', () => {
  test('page loads with its heading, a note box and a disabled action that says why; nothing is sent', async ({ page }) => {
    const diag = new PageDiagnostics(page);
    const api = await stubViewOnceApi(page.context());
    await page.goto('/one-time-note/');
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Send a Password or Note That Opens Once');
    await expect(page.getByTestId('note-input')).toBeVisible();
    await expect(page.getByTestId('tool-action')).toBeDisabled();
    await expect(page.getByTestId('action-hint')).toHaveText('Write a note first');
    await expect(page.getByTestId('tool-action')).toHaveText('Create note link');
    await expect(page.getByTestId('upload-explainer')).toContainText('Not sent: the key, the note itself');
    await expect(page.getByTestId('note-count')).toContainText('0 of 5,000 characters');
    await expect(page.getByTestId('report-abuse')).toContainText('To report a link that is being misused');
    await expect(page.getByTestId('report-abuse').getByRole('link', { name: 'GitHub' })).toHaveAttribute('href', /github\.com\/.+\/issues/);
    await page.waitForTimeout(300);
    expect(api.seen, 'nothing is requested until a link is made').toHaveLength(0);
    expect(diag.allErrors, `errors: ${diag.allErrors.join(' | ')}`).toEqual([]);
  });

  test('after the link is made, the sender is told not to open it to test', async ({ page }) => {
    await openNote(page, NOTE);
    await expect(page.getByTestId('sender-tip')).toHaveCount(0);
    await createLink(page);
    await expect(page.getByTestId('sender-tip')).toHaveText(/Tell them: it opens once, so don.t open it yourself to test./);
  });

  test('the server receives only ciphertext and the expiry; the link decrypts to the exact text', async ({ page }) => {
    const all: { url: string; headers: Record<string, string>; body: Buffer | null }[] = [];
    page.on('request', async (req) => all.push({ url: req.url(), headers: req.headers(), body: req.postDataBuffer() }));
    const api = await openNote(page, NOTE);
    await page.getByTestId('ttl-3600').click();
    const link = await createLink(page);

    expect(link).toMatch(UUID_IN_LINK);
    const posts = api.seen.filter((r) => r.method === 'POST');
    expect(posts).toHaveLength(1);
    const upload = posts[0];
    expect(new URL(upload.url).pathname).toBe('/api/view-once');
    expect(upload.headers['x-ttl']).toBe('3600');
    expect(upload.headers['content-type']).toBe('application/octet-stream');

    const body = upload.body!;
    // 2-byte length + "text/plain" + the UTF-8 text, plus AES-GCM's 16-byte tag.
    expect(body.length).toBe(2 + 'text/plain'.length + Buffer.byteLength(NOTE) + 16);
    for (const word of ['Door code', '4821', 'second floor', '<b>']) {
      expect(body.includes(Buffer.from(word)), `"${word}" in the upload`).toBe(false);
    }
    const opened = await decryptUpload(body, link);
    expect(opened.type).toBe('text/plain');
    expect(opened.image.toString('utf8')).toBe(NOTE);

    // The key is only after the #: no request carries it, or the note, anywhere.
    const { key, fragment } = linkSecrets(link);
    const keyText = [key.toString('base64url'), key.toString('base64'), fragment.split('.')[0]];
    for (const r of all) {
      const text = `${r.url}\n${JSON.stringify(r.headers)}`;
      for (const secret of [...keyText, '4821', 'Door code']) expect(text.includes(secret), `${secret} in ${r.url}`).toBe(false);
      if (r.body) for (const secret of ['4821', 'Door code']) expect(r.body.includes(Buffer.from(secret))).toBe(false);
    }

    await expect(page.getByTestId('fact-once')).toContainText('Opens once');
    await expect(page.getByTestId('fact-expiry')).toContainText('1 hour');
    await expect(page.getByTestId('fact-copy')).toContainText('copy the text or take a screenshot');
    await expect(page.getByTestId('fact-uploaded')).toContainText('Not uploaded: the key, the note.');
  });

  test('each expiry is what is sent, and the Copy link button copies the link', async ({ page, browserName, context }) => {
    const api = await openNote(page, 'short');
    for (const seconds of [3600, 21600, 86400, 604800]) {
      await page.getByTestId(`ttl-${seconds}`).click();
      await createLink(page);
      expect(api.seen.filter((r) => r.method === 'POST').at(-1)!.headers['x-ttl']).toBe(String(seconds));
      await page.getByTestId('edit-again').click();
    }
    if (browserName === 'chromium') {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      const link = await createLink(page);
      await page.getByTestId('download-button').click();
      await expect(page.getByTestId('download-button')).toContainText('Link copied');
      expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(link);
    }
  });

  test('the link opens once: nothing is fetched until Show note, then the exact text, then it is gone', async ({
    page,
    context,
    baseURL,
    browserName,
  }) => {
    const api = await openNote(page, NOTE);
    const link = await createLink(page);
    await routeNotePages(context, baseURL!);

    const recipient = await context.newPage();
    await recipient.goto(link);
    await expect(recipient.getByTestId('view-once-ready')).toBeVisible();
    await expect(recipient.getByTestId('view-once-open')).toHaveText('Show note');
    await expect(recipient.getByTestId('report-abuse')).toContainText('To report a link that is being misused');
    await recipient.waitForTimeout(500);
    expect(api.seen.filter((r) => r.method === 'GET'), 'no fetch before Show note').toHaveLength(0);

    await recipient.getByTestId('view-once-open').click();
    const shown = recipient.getByTestId('note-text');
    await expect(shown).toBeVisible();
    expect(await shown.textContent()).toBe(NOTE);
    const gets = api.seen.filter((r) => r.method === 'GET');
    expect(gets).toHaveLength(1);
    expect(gets[0].url).not.toContain('#');
    expect(api.store.size, 'the stub deleted it on the first read, as the function does').toBe(0);

    if (browserName === 'chromium') {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      await recipient.getByTestId('note-copy').click();
      await expect(recipient.getByTestId('note-copy')).toHaveText('Copied');
      // The Windows clipboard turns \n into \r\n.
      expect((await recipient.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, '\n')).toBe(NOTE);
    } else {
      await expect(recipient.getByTestId('note-copy')).toBeVisible();
    }

    const again = await context.newPage();
    await again.goto(link);
    await again.getByTestId('view-once-open').click();
    await expect(again.getByTestId('view-once-error')).toContainText('This note is no longer available');
    await expect(again.getByRole('link', { name: 'Write a one-time note' })).toHaveAttribute('href', '/one-time-note/');
  });

  test('a link with a damaged key, or none, does not open', async ({ page, context, baseURL }) => {
    const api = await openNote(page, NOTE);
    const link = await createLink(page);
    await routeNotePages(context, baseURL!);

    const noKey = await context.newPage();
    await noKey.goto(link.split('#')[0]);
    await expect(noKey.getByTestId('view-once-error')).toContainText('not complete');
    expect(api.seen.filter((r) => r.method === 'GET'), 'an incomplete link fetches nothing').toHaveLength(0);

    const { fragment } = linkSecrets(link);
    const wrong = `${fragment[0] === 'A' ? 'B' : 'A'}${fragment.slice(1)}`;
    const damaged = await context.newPage();
    await damaged.goto(`${link.split('#')[0]}#${wrong}`);
    await damaged.getByTestId('view-once-open').click();
    await expect(damaged.getByTestId('view-once-error')).toContainText('The note could not be decrypted');
  });

  test('a server error is said in the action slot and the action can be tried again', async ({ page }) => {
    const api = await openNote(page, NOTE);
    api.failNextPost(503);
    await page.getByTestId('tool-action').click();
    await expect(page.getByTestId('action-error')).toContainText('error 503');
    await expect(page.getByTestId('step-prompt')).toContainText('could not be made');
    await createLink(page);
    await expect(page.getByTestId('share-link')).toHaveValue(UUID_IN_LINK);
  });

  test('the length limit: 5,000 characters are accepted, 5,001 are not, and an empty note is not', async ({ page }) => {
    const api = await openNote(page, 'x');
    const action = page.getByTestId('tool-action');

    await page.getByTestId('note-input').fill('   \n  ');
    await expect(action).toBeDisabled();
    await expect(page.getByTestId('action-hint')).toHaveText('Write a note first');

    await page.getByTestId('note-input').fill('x'.repeat(5001));
    await expect(action).toBeDisabled();
    await expect(page.getByTestId('action-hint')).toContainText('over the 5,000-character limit');
    await expect(page.getByTestId('step-prompt')).toContainText('1 character over');
    await expect(page.getByTestId('note-count')).toContainText('5,001 of 5,000');
    expect(api.seen.filter((r) => r.method === 'POST'), 'an over-long note is never sent').toHaveLength(0);

    // The most a note can hold in bytes: 5,000 characters of 3-byte text.
    const wide = '€'.repeat(5000);
    await page.getByTestId('note-input').fill(wide);
    await expect(action).toBeEnabled();
    const link = await createLink(page);
    const opened = await decryptUpload(api.seen.find((r) => r.method === 'POST')!.body!, link);
    expect(opened.image.toString('utf8')).toBe(wide);
  });
});

test.describe('One-Time Note — optional password', () => {
  test('the password is on no request; only the link key plus the password decrypts', async ({ page }) => {
    const all: { url: string; headers: Record<string, string>; body: Buffer | null }[] = [];
    page.on('request', async (req) => all.push({ url: req.url(), headers: req.headers(), body: req.postDataBuffer() }));
    const api = await openNote(page, NOTE);
    await page.getByTestId('password').fill(PASSWORD);
    const link = await createLink(page);

    expect(new URL(link).hash.slice(1)).toMatch(/^[A-Za-z0-9_-]{43}\.[A-Za-z0-9_-]{16}\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{22}\.600000$/);
    expect(link).not.toContain(PASSWORD);
    await expect(page.getByTestId('fact-password')).toContainText('does not use up the view');
    for (const r of all) {
      expect(`${r.url}\n${JSON.stringify(r.headers)}`.includes(PASSWORD), `password in ${r.url}`).toBe(false);
      if (r.body) expect(r.body.includes(Buffer.from(PASSWORD))).toBe(false);
    }
    const body = api.seen.find((r) => r.method === 'POST')!.body!;
    await expect(decryptUpload(body, link)).rejects.toThrow();
    expect(await decryptPasswordUpload(body, link, 'not the password')).toBeNull();
    const opened = await decryptPasswordUpload(body, link, PASSWORD);
    expect(opened?.type).toBe('text/plain');
    expect(opened!.image.toString('utf8')).toBe(NOTE);
  });

  test('a wrong password makes no request and does not use up the view; the right one shows the note', async ({
    page,
    context,
    baseURL,
  }) => {
    const api = await openNote(page, NOTE);
    await page.getByTestId('password').fill(PASSWORD);
    const link = await createLink(page);
    await routeNotePages(context, baseURL!);

    const recipient = await context.newPage();
    await openLink(recipient, link);
    await expect(recipient.getByTestId('view-once-password')).toBeVisible();

    await recipient.getByTestId('view-once-open').click();
    await expect(recipient.getByTestId('view-once-problem')).toContainText('Type the password');
    await recipient.getByTestId('view-once-password').fill('wrong password');
    await recipient.getByTestId('view-once-open').click();
    await expect(recipient.getByTestId('view-once-problem')).toContainText('That password is not right');
    await expect(recipient.getByTestId('view-once-problem')).toContainText('note has not been opened');
    expect(api.seen.filter((r) => r.method === 'GET'), 'a wrong password sends nothing').toHaveLength(0);
    expect(api.store.size, 'the note is still waiting').toBe(1);

    await recipient.getByTestId('view-once-password').fill(PASSWORD);
    await recipient.getByTestId('view-once-open').click();
    expect(await recipient.getByTestId('note-text').textContent()).toBe(NOTE);
    expect(api.seen.filter((r) => r.method === 'GET')).toHaveLength(1);
  });
});

test.describe('One-Time Note — what a crafted link can do', () => {
  test('HTML and script in a note are shown as inert text: nothing runs, no element is created', async ({ page, context, baseURL }) => {
    const api = await stubViewOnceApi(context);
    await routeNotePages(context, baseURL!);
    const hostile =
      '<script>window.__pwned = 1</script><img src=x onerror="window.__pwned = 2"><iframe srcdoc="<script>parent.__pwned=3</script>"></iframe><a href="javascript:window.__pwned=4">go</a>';
    const link = await plantLink(api, new URL(baseURL!).origin, 'text/plain', Buffer.from(hostile)).then((l) =>
      l.replace('/view/', '/note/'),
    );
    const dialogs: string[] = [];
    page.on('dialog', (d) => {
      dialogs.push(d.message());
      void d.dismiss();
    });
    await openLink(page, link);
    await page.getByTestId('view-once-open').click();
    const shown = page.getByTestId('note-text');
    expect(await shown.textContent()).toBe(hostile);
    await page.waitForTimeout(500);
    expect(await page.evaluate(() => (window as unknown as { __pwned?: number }).__pwned)).toBeUndefined();
    expect(dialogs).toEqual([]);
    // The only child is the text node; no element was made from the text.
    expect(await shown.evaluate((el) => el.children.length)).toBe(0);
    expect(await shown.locator('*').count()).toBe(0);
    expect(await page.locator('main img, main iframe, main a[href^="javascript"]').count()).toBe(0);
  });

  test('other types are still refused, and a note link opened as an image link still shows only text', async ({ page, context, baseURL }) => {
    const api = await stubViewOnceApi(context);
    await routeNotePages(context, baseURL!);
    await routeViewPages(context, baseURL!);
    const origin = new URL(baseURL!).origin;

    const html = await plantLink(api, origin, 'text/html', Buffer.from('<script>window.__pwned = 1</script>'));
    await page.goto(html.replace('/view/', '/note/'));
    await page.getByTestId('view-once-open').click();
    await expect(page.getByTestId('view-once-error')).toContainText('does not hold an image or a note');
    await expect(page.getByTestId('note-text')).toHaveCount(0);

    const svg = await plantLink(api, origin, 'image/svg+xml', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'));
    await page.goto(svg);
    await page.getByTestId('view-once-open').click();
    await expect(page.getByTestId('view-once-error')).toContainText('does not hold an image or a note');

    // A note link whose path was changed to /view/ shows the same inert text, not markup.
    const note = await plantLink(api, origin, 'text/plain', Buffer.from('<b>x</b>'));
    await page.goto(note);
    await page.getByTestId('view-once-open').click();
    expect(await page.getByTestId('note-text').textContent()).toBe('<b>x</b>');
  });

  test('View-Once Image links, new and old, still open as images', async ({ page, context, baseURL }) => {
    const api = await stubViewOnceApi(context);
    await routeViewPages(context, baseURL!);
    const origin = new URL(baseURL!).origin;
    const png = await readFile(FIXTURE.png);
    for (const legacy of [false, true]) {
      const link = await plantLink(api, origin, 'image/png', png, legacy);
      await openLink(page, link);
      await expect(page.getByTestId('view-once-open')).toHaveText('Open image');
      await page.getByTestId('view-once-open').click();
      await expectImageRendered(page.getByTestId('view-once-image'));
      await expect(page.getByTestId('note-text')).toHaveCount(0);
    }
  });

  test('offline: Show note says so, keeps the note waiting, and works once back online', async ({ page, context, baseURL }) => {
    const api = await openNote(page, NOTE);
    const link = await createLink(page);
    await routeNotePages(context, baseURL!);
    const recipient = await context.newPage();
    await openLink(recipient, link);

    // A later route wins over the stub: the request fails as it would with no network.
    const down = (route: import('@playwright/test').Route) => route.abort('internetdisconnected');
    await context.route(/\/api\/view-once\//, down);
    await recipient.getByTestId('view-once-open').click();
    await expect(recipient.getByTestId('view-once-problem')).toContainText(/offline|Could not reach/);
    expect(api.store.size, 'nothing was used up').toBe(1);
    await context.unroute(/\/api\/view-once\//, down);
    await recipient.getByTestId('view-once-open').click();
    expect(await recipient.getByTestId('note-text').textContent()).toBe(NOTE);
  });
});

test.describe('One-Time Note — pages and links', () => {
  test('the task page starts on 1 hour and sends that expiry', async ({ page }) => {
    const api = await openNote(page, 'hunter2', '/send-password-one-time-link/');
    await expect(page.getByTestId('ttl-3600')).toHaveAttribute('aria-pressed', 'true');
    await createLink(page);
    expect(api.seen.filter((r) => r.method === 'POST').at(-1)!.headers['x-ttl']).toBe('3600');
  });

  test('the note, its task page and View-Once Image link to each other, and the offline notice shows', async ({ page }) => {
    await page.goto('/one-time-note/');
    await expect(page.getByRole('region', { name: 'Related tools' }).getByRole('link', { name: /View-Once Image/ })).toHaveAttribute(
      'href',
      '/view-once-image/',
    );
    await expect(page.getByRole('region', { name: 'Popular tasks' }).getByRole('link', { name: /Send a Password/ })).toHaveAttribute(
      'href',
      '/send-password-one-time-link/',
    );
    await page.goto('/view-once-image/');
    await expect(page.getByRole('region', { name: 'Related tools' }).getByRole('link', { name: /One-Time Note/ })).toHaveAttribute(
      'href',
      '/one-time-note/',
    );
    await page.goto('/one-time-note/');
    await page.evaluate(() => {
      Object.defineProperty(Navigator.prototype, 'onLine', { get: () => false, configurable: true });
      window.dispatchEvent(new Event('offline'));
    });
    await expect(page.getByTestId('view-once-offline')).toContainText('You are offline');
    await expect(page.getByTestId('action-hint')).toContainText('offline');
  });
});
