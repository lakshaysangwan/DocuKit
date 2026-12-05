/**
 * A cheap byte check for a digital signature in a PDF: a signature dictionary
 * has a `/ByteRange [` entry and is of type `/Sig`. This is not a verification
 * and it does not need the file parsed. It only decides whether to warn that a
 * tool which rewrites the file will remove the signature.
 */

const CHUNK = 8 * 1024 * 1024;
const OVERLAP = 32;
/** Above this, look only at the start and the end (signatures are appended at the end). */
const FULL_SCAN_LIMIT = 120 * 1024 * 1024;
const EDGE = 16 * 1024 * 1024;

const BYTE_RANGE = /\/ByteRange\s*\[/;
const SIG_TYPE = /\/Sig(?![A-Za-z0-9])/;

export interface SignatureScan {
  byteRange: boolean;
  sig: boolean;
}

export function scanText(text: string, into: SignatureScan = { byteRange: false, sig: false }): SignatureScan {
  if (!into.byteRange && BYTE_RANGE.test(text)) into.byteRange = true;
  if (!into.sig && SIG_TYPE.test(text)) into.sig = true;
  return into;
}

export function bytesHaveSignature(bytes: Uint8Array): boolean {
  const decoder = new TextDecoder('latin1');
  const found: SignatureScan = { byteRange: false, sig: false };
  for (let at = 0; at < bytes.length && !(found.byteRange && found.sig); at += CHUNK) {
    scanText(decoder.decode(bytes.subarray(at, Math.min(bytes.length, at + CHUNK + OVERLAP))), found);
  }
  return found.byteRange && found.sig;
}

export async function fileHasSignature(file: Blob): Promise<boolean> {
  try {
    const found: SignatureScan = { byteRange: false, sig: false };
    const decoder = new TextDecoder('latin1');
    const scan = async (from: number, to: number) => {
      for (let at = from; at < to && !(found.byteRange && found.sig); at += CHUNK) {
        const part = file.slice(at, Math.min(to, at + CHUNK + OVERLAP));
        scanText(decoder.decode(await part.arrayBuffer()), found);
      }
    };
    if (file.size <= FULL_SCAN_LIMIT) await scan(0, file.size);
    else {
      await scan(0, EDGE);
      await scan(file.size - EDGE, file.size);
    }
    return found.byteRange && found.sig;
  } catch {
    return false;
  }
}

export const SIGNATURE_WARNING =
  'This file has a digital signature. Changing it will remove the signature. Sign again as the last step.';
