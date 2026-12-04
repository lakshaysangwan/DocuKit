import { describe, it, expect } from 'vitest';
import {
  BUNDLE_MAX_ITEMS,
  decryptContent,
  packBundle,
  packPayload,
  parseLink,
  sealBundle,
  unlockLink,
  unpackBundle,
} from './view-once';

const ID = '0f8fad5b-d9cb-469f-a165-70867728950e';
const A = new Uint8Array(Array.from({ length: 300 }, (_, i) => (i * 5) & 255));
const P = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34, 0, 1, 2, 3, 255, 254]);
const items = [
  { type: 'image/png', name: 'a.png', bytes: A },
  { type: 'application/pdf', name: 'Scan é.pdf', bytes: P },
  { type: 'image/jpeg', name: 'b.jpg', bytes: new Uint8Array(0) },
];

async function open(fragment: string, password = '') {
  const link = parseLink(`/view/${ID}`, `#${fragment}`);
  if ('error' in link) throw new Error(link.error);
  return { link, key: await unlockLink(link, password) };
}

describe('view-once container (several files)', () => {
  it('round-trips names, types and bytes through seal and open', async () => {
    const sealed = await sealBundle(items);
    const { link, key } = await open(sealed.fragment);
    const got = await decryptContent(sealed.cipher, link, key!);
    if (!('items' in got)) throw new Error('expected a container');
    expect(got.items).toEqual(items);
    // No name or type is readable in what the server would hold.
    const text = Buffer.from(sealed.cipher).toString('latin1');
    expect(text.includes('a.png') || text.includes('application/pdf')).toBe(false);
  });

  it('works with a password, and a wrong password gets no key', async () => {
    const sealed = await sealBundle(items, 'a long password');
    const wrong = await open(sealed.fragment, 'wrong');
    expect(wrong.key).toBeNull();
    const right = await open(sealed.fragment, 'a long password');
    const got = await decryptContent(sealed.cipher, right.link, right.key!);
    expect('items' in got && got.items.length).toBe(3);
  });

  it('starts with the version byte, and the single form never does', () => {
    expect(packBundle(items)[0]).toBe(1);
    expect(packPayload('image/png', A)[0]).toBe(0);
  });

  it('refuses a container that is cut short, padded, or names an unsafe type', () => {
    const whole = packBundle(items);
    expect(() => unpackBundle(whole.subarray(0, whole.length - 1))).toThrow();
    expect(() => unpackBundle(new Uint8Array([...whole, 0]))).toThrow();
    expect(() => unpackBundle(whole.subarray(0, 3))).toThrow();
    expect(() => unpackBundle(packBundle([{ type: 'text/html', name: 'x.html', bytes: A }]))).toThrow();
    expect(() => unpackBundle(packBundle(Array.from({ length: BUNDLE_MAX_ITEMS + 1 }, () => items[0])))).toThrow();
    const bad = whole.slice();
    bad[0] = 2;
    expect(() => unpackBundle(bad)).toThrow();
  });

  it('a tampered ciphertext does not decrypt', async () => {
    const sealed = await sealBundle(items);
    const { link, key } = await open(sealed.fragment);
    const bad = sealed.cipher.slice();
    bad[bad.length >> 1] ^= 1;
    await expect(decryptContent(bad, link, key!)).rejects.toThrow();
  });

  it('opens links made before the container existed (frozen single-image fixtures)', async () => {
    const expected = new Uint8Array(Array.from({ length: 40 }, (_, i) => (i * 7 + 3) & 255));
    const fixtures: [string, string, string][] = [
      [
        '3909440af10d0cb63e1a257e56b5b9db146838e606455b5afc023e06808891a33cf5a9d99caea9258b3f409ec10d3847c16665064f20085c6d527e6bbf8d822aae9591',
        'OiaaI6bhQHIGy1YdMMdasbLNLF6jeajSF8lNM5tAmpw.5m8fItzBRpOfmxpK',
        '',
      ],
      [
        '469c2ee8559fc305b752985fc649c8c69d4b96f0c286dedaa606ad949d47c4b7956de229f66e91c5e81428f135a3849c97e40f75fd5f19721af0cdeef21f47cffa8650',
        'a7L7qlSzsHnmCw_h89bVHAg1YRIHQgl2ibNo5G9m4vY.aP7g6hzjpDFn5NXy.8QvTsLZQK7fzO5IogiIScA.lAGF0PgRmAD4xganXnN7hQ.600000',
        'correct horse battery',
      ],
    ];
    for (const [hex, fragment, password] of fixtures) {
      const { link, key } = await open(fragment, password);
      const got = await decryptContent(new Uint8Array(Buffer.from(hex, 'hex')), link, key!);
      expect(got).toEqual({ type: 'image/png', image: expected });
    }
  });
});
