/**
 * "Continue with this file": carry one tool's result into the next tool without
 * a download and a re-upload, and without the file leaving the browser.
 *
 * How it works
 *   - The result is written to IndexedDB (database `docukit-handoff`), one slot,
 *     as ArrayBuffer chunks of at most 16 MB. WebKit cannot store a Blob in
 *     IndexedDB, so nothing here ever stores one.
 *   - The next tool's address carries a random token in the fragment
 *     (`#handoff=<token>`). A fragment is never sent to a server.
 *   - The tab that wrote the file keeps the token in sessionStorage. Another tab,
 *     or somebody who was sent the link, has no such marker and cannot read the file.
 *   - A stored file is thrown away after ten minutes, whenever any tool page opens,
 *     and as soon as it has been used or declined.
 *
 * Everything fails quietly: if storage is missing or blocked, `probeHandoffStorage`
 * says so and the interface simply does not offer the hand-off.
 */

export const HANDOFF_DB = 'docukit-handoff';
export const HANDOFF_TTL_MS = 10 * 60 * 1000;
export const HANDOFF_CHUNK_BYTES = 16 * 1024 * 1024;
/** Phones and tablets (coarse pointer): iOS Safari is stingy with storage. */
export const HANDOFF_MAX_COARSE = 50 * 1024 * 1024;
export const HANDOFF_MAX_FINE = 150 * 1024 * 1024;

const HASH_KEY = 'handoff';
const MARKER_KEY = 'docukit-handoff-token';
/** Cheap "is there anything stored" note, so a visit does not open the database for nothing. */
const META_KEY = 'docukit-handoff-meta';

export interface HandoffMeta {
  token: string;
  name: string;
  type: string;
  /** Slug of the tool that made the file. */
  fromSlug: string;
  size: number;
  pages?: number;
  /** A caution the next tool repeats on its confirmation card (e.g. blur can sometimes be undone). */
  warning?: string;
  createdAt: number;
  chunks: number;
}

export interface HandoffInput {
  buffer: ArrayBuffer;
  name: string;
  type: string;
  fromSlug: string;
  pages?: number;
  warning?: string;
}

// ── Pure helpers (unit-tested) ────────────────────────────────────────────────

export function splitChunks(buffer: ArrayBuffer, chunkBytes = HANDOFF_CHUNK_BYTES): ArrayBuffer[] {
  if (buffer.byteLength <= chunkBytes) return [buffer];
  const out: ArrayBuffer[] = [];
  for (let at = 0; at < buffer.byteLength; at += chunkBytes) out.push(buffer.slice(at, at + chunkBytes));
  return out;
}

export function joinChunks(chunks: ArrayBuffer[]): ArrayBuffer {
  if (chunks.length === 1) return chunks[0];
  const total = chunks.reduce((sum, c) => sum + c.byteLength, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const c of chunks) {
    out.set(new Uint8Array(c), at);
    at += c.byteLength;
  }
  return out.buffer;
}

export function isExpired(createdAt: number, now = Date.now(), ttl = HANDOFF_TTL_MS): boolean {
  return !(now - createdAt < ttl) || createdAt > now + 60_000;
}

export function sizeCap(coarsePointer: boolean): number {
  return coarsePointer ? HANDOFF_MAX_COARSE : HANDOFF_MAX_FINE;
}

export function tokenFromHash(hash: string): string | null {
  const m = /^#?(?:.*&)?handoff=([A-Za-z0-9_-]{16,64})(?:&.*)?$/.exec(hash);
  return m ? m[1] : null;
}

export function hashFor(token: string): string {
  return `#${HASH_KEY}=${token}`;
}

/** The same matching the drop zone applies to a dropped file. */
export function acceptsFile(accept: string[], file: { name: string; type: string }): boolean {
  return accept.some((a) => {
    if (a.endsWith('/*')) return file.type.startsWith(a.slice(0, -1));
    return file.type === a || file.name.toLowerCase().endsWith(a.replace('image/', '.').replace('application/', '.'));
  });
}

function makeToken(): string {
  const bytes = new Uint8Array(24);
  crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ── Browser storage ───────────────────────────────────────────────────────────

function storageOk(): boolean {
  try {
    return typeof indexedDB !== 'undefined' && indexedDB !== null && typeof sessionStorage !== 'undefined';
  } catch {
    return false;
  }
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    let req: IDBOpenDBRequest;
    try {
      req = indexedDB.open(HANDOFF_DB, 1);
    } catch (err) {
      reject(err);
      return;
    }
    req.onupgradeneeded = () => {
      const db = req.result;
      db.createObjectStore('meta');
      db.createObjectStore('chunks');
      db.createObjectStore('probe');
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('indexedDB open failed'));
    req.onblocked = () => reject(new Error('indexedDB blocked'));
  });
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function finished(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error('transaction aborted'));
  });
}

function safeStorage<T>(fn: () => T, fallback: T): T {
  try {
    return fn();
  } catch {
    return fallback;
  }
}

let probe: Promise<boolean> | null = null;

/**
 * Write a small buffer, read it back and compare. Only when this passes does
 * the result screen offer "Next?". Checked once per page.
 */
export function probeHandoffStorage(): Promise<boolean> {
  if (probe) return probe;
  probe = (async () => {
    if (!storageOk()) return false;
    let db: IDBDatabase | null = null;
    try {
      db = await openDb();
      const sample = new Uint8Array(1024);
      for (let i = 0; i < sample.length; i++) sample[i] = (i * 31 + 7) & 255;
      const write = db.transaction('probe', 'readwrite');
      write.objectStore('probe').put(sample.buffer.slice(0), 'sample');
      await finished(write);
      const read = db.transaction('probe', 'readwrite');
      const got = (await request(read.objectStore('probe').get('sample'))) as ArrayBuffer | undefined;
      read.objectStore('probe').delete('sample');
      await finished(read);
      if (!(got instanceof ArrayBuffer) || got.byteLength !== sample.length) return false;
      const view = new Uint8Array(got);
      return view[0] === sample[0] && view[1023] === sample[1023] && view[500] === sample[500];
    } catch {
      return false;
    } finally {
      db?.close();
    }
  })();
  return probe;
}

/** Throw the stored copy away. Safe to call at any time. */
export async function deleteHandoff(): Promise<void> {
  safeStorage(() => sessionStorage.removeItem(MARKER_KEY), undefined);
  safeStorage(() => localStorage.removeItem(META_KEY), undefined);
  if (!storageOk()) return;
  let db: IDBDatabase | null = null;
  try {
    db = await openDb();
    const tx = db.transaction(['meta', 'chunks'], 'readwrite');
    tx.objectStore('meta').clear();
    tx.objectStore('chunks').clear();
    await finished(tx);
  } catch {
    // Nothing to clean up if storage is not there.
  } finally {
    db?.close();
  }
}

/**
 * Store a result and return its token, or null if it could not be stored and
 * read back exactly.
 */
export async function putHandoff(input: HandoffInput): Promise<string | null> {
  if (!storageOk()) return null;
  let db: IDBDatabase | null = null;
  try {
    db = await openDb();
    const token = makeToken();
    const chunks = splitChunks(input.buffer);
    const meta: HandoffMeta = {
      token,
      name: input.name,
      type: input.type,
      fromSlug: input.fromSlug,
      size: input.buffer.byteLength,
      pages: input.pages,
      warning: input.warning,
      createdAt: Date.now(),
      chunks: chunks.length,
    };
    const tx = db.transaction(['meta', 'chunks'], 'readwrite');
    tx.objectStore('meta').clear();
    tx.objectStore('chunks').clear();
    tx.objectStore('meta').put(meta, 'slot');
    chunks.forEach((c, i) => tx.objectStore('chunks').put(c, i));
    await finished(tx);

    // Read it back before telling anyone it is there.
    const check = db.transaction(['meta', 'chunks'], 'readonly');
    const stored = (await request(check.objectStore('meta').get('slot'))) as HandoffMeta | undefined;
    const last = (await request(check.objectStore('chunks').get(chunks.length - 1))) as ArrayBuffer | undefined;
    await finished(check);
    if (!stored || stored.token !== token || !last || last.byteLength !== chunks[chunks.length - 1].byteLength) {
      await deleteHandoff();
      return null;
    }
    sessionStorage.setItem(MARKER_KEY, token);
    localStorage.setItem(META_KEY, JSON.stringify({ token, createdAt: meta.createdAt }));
    return token;
  } catch {
    await deleteHandoff();
    return null;
  } finally {
    db?.close();
  }
}

export type PeekResult =
  | { status: 'ok'; meta: HandoffMeta }
  /** Not this tab's file (another tab, or a shared link): offer nothing, touch nothing. */
  | { status: 'foreign' }
  /** This tab wrote it but it is gone, old or unreadable. */
  | { status: 'failed' };

/** Look at the stored file's details without reading its bytes. */
export async function peekHandoff(token: string): Promise<PeekResult> {
  if (!storageOk()) return { status: 'foreign' };
  if (safeStorage(() => sessionStorage.getItem(MARKER_KEY), null) !== token) return { status: 'foreign' };
  let db: IDBDatabase | null = null;
  try {
    db = await openDb();
    const tx = db.transaction('meta', 'readonly');
    const meta = (await request(tx.objectStore('meta').get('slot'))) as HandoffMeta | undefined;
    await finished(tx);
    if (!meta || meta.token !== token || isExpired(meta.createdAt)) {
      await deleteHandoff();
      return { status: 'failed' };
    }
    return { status: 'ok', meta };
  } catch {
    return { status: 'failed' };
  } finally {
    db?.close();
  }
}

/** Read the stored bytes back as a file. Null if anything is missing or does not add up. */
export async function readHandoff(meta: HandoffMeta): Promise<File | null> {
  if (!storageOk()) return null;
  let db: IDBDatabase | null = null;
  try {
    db = await openDb();
    const tx = db.transaction('chunks', 'readonly');
    const store = tx.objectStore('chunks');
    const parts = await Promise.all(Array.from({ length: meta.chunks }, (_, i) => request(store.get(i)) as Promise<ArrayBuffer | undefined>));
    await finished(tx);
    if (parts.some((p) => !(p instanceof ArrayBuffer))) return null;
    const buffer = joinChunks(parts as ArrayBuffer[]);
    if (buffer.byteLength !== meta.size) return null;
    return new File([buffer], meta.name, { type: meta.type });
  } catch {
    return null;
  } finally {
    db?.close();
  }
}

/**
 * Called whenever a tool page opens: drop a stored file that is older than ten
 * minutes. Reads only a small note in localStorage, so a visit with nothing
 * stored never opens the database.
 */
export function cleanupExpiredHandoff(): void {
  const raw = safeStorage(() => localStorage.getItem(META_KEY), null);
  if (!raw) return;
  let createdAt: number;
  try {
    createdAt = Number((JSON.parse(raw) as { createdAt?: number }).createdAt);
  } catch {
    createdAt = 0;
  }
  if (!createdAt || isExpired(createdAt)) {
    // Another tab's marker may still point at it; its next read finds it gone and says so.
    void deleteHandoff();
  }
}

/** Remove `#handoff=…` from the address bar, keeping the rest of the address. */
export function clearHandoffHash(): void {
  try {
    if (tokenFromHash(location.hash)) {
      history.replaceState(history.state, '', location.pathname + location.search);
    }
  } catch {
    // Not worth failing for.
  }
}

/** Whether the visitor's main pointer is a finger. */
export function isCoarsePointer(): boolean {
  return safeStorage(() => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches, false);
}
