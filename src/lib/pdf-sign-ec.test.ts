import { describe, it, expect } from 'vitest';
import { loadP12, EC_CERTIFICATE_MESSAGE, NO_KEY_MESSAGE } from './pdf-sign';
import { makeEcP12, makeP12 } from '../../tests/e2e/helpers/digital-signature';

const ab = (b: Buffer) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;

describe('loadP12 with an elliptic-curve key', () => {
  it('says plainly that only RSA works', async () => {
    const p12 = await makeEcP12('EC Person', 'pw');
    await expect(loadP12(ab(p12), 'pw')).rejects.toThrow(EC_CERTIFICATE_MESSAGE);
    expect(EC_CERTIFICATE_MESSAGE).toBe('This certificate uses an elliptic-curve (EC) key. Only RSA certificates can sign here for now.');
  });

  it('still opens an RSA one', async () => {
    const p12 = await makeP12('RSA Person', 'pw');
    const { certificate } = await loadP12(ab(p12), 'pw');
    expect(certificate.subject.getField('CN').value).toBe('RSA Person');
    expect(NO_KEY_MESSAGE).toMatch(/no private key/);
  });
});
