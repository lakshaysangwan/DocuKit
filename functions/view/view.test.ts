import { describe, it, expect, vi } from 'vitest';
import { onRequest as viewPage } from './[[path]]';
import { onRequest as notePage } from '../note/[[path]]';

/**
 * Link-preview bots (WhatsApp, Telegram, iMessage, Slack) GET a pasted /view/<id>
 * or /note/<id> link. That GET must only hand back the static page: it must not
 * read or delete anything in KV, or a preview would use up the one open. The
 * neutral <title>/og:* meta lives in that static page (src/pages/view|note), and
 * is asserted in tests/e2e/tools/view-once-preview.spec.ts.
 */
function run(handler: typeof viewPage, path: string, id: string) {
  const assets = vi.fn(async () => new Response('<html></html>'));
  const kv = { get: vi.fn(), put: vi.fn(), delete: vi.fn() };
  const next = vi.fn();
  return handler({
    request: new Request(`https://docukit.uk/${path}/${id}`),
    params: { path: [id] },
    env: { ASSETS: { fetch: assets }, VIEW_ONCE: kv },
    next,
  } as never).then((res) => ({ res, assets, kv, next }));
}

describe.each([
  ['view', viewPage],
  ['note', notePage],
] as const)('GET /%s/<id> (what a link preview fetches)', (name, handler) => {
  it('serves only the static page and touches neither KV nor the API', async () => {
    const { res, assets, kv } = await run(handler, name, '5b1e3c1c-2f7a-4d0a-9d6b-0c4b2d9a1e11');
    expect(res.status).toBe(200);
    expect(assets).toHaveBeenCalledTimes(1);
    const fetched = new URL((assets.mock.calls[0] as unknown as [Request])[0].url);
    expect(fetched.pathname).toBe(`/${name}/index.html`);
    expect(kv.get).not.toHaveBeenCalled();
    expect(kv.put).not.toHaveBeenCalled();
    expect(kv.delete).not.toHaveBeenCalled();
  });
});
