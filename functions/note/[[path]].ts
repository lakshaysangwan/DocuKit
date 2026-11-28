/**
 * Cloudflare Pages Function — One-Time Note Recipient Page
 *
 * Catches /note/:id and serves the static /note/index.html.
 * The React island reads the UUID from window.location.pathname
 * and the decryption key from the URL fragment.
 */
export const onRequest: PagesFunction = async (context) => {
  const segments = (context.params.path as string[]) || [];

  // /note/ or /note/index.html → let Cloudflare serve the static asset directly
  if (segments.length === 0 || segments[0] === 'index.html') {
    return context.next();
  }

  // /note/:id → serve the static note page from the asset bucket
  const url = new URL(context.request.url);
  url.pathname = '/note/index.html';
  return (context.env as { ASSETS: { fetch: typeof fetch } }).ASSETS.fetch(
    new Request(url.toString()),
  );
};
