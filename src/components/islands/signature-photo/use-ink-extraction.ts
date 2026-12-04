import { useEffect, useRef, useState, type RefObject } from 'react';
import type { RgbaImage } from '@/lib/sign/signature-extract';
import type { InkExtractor, SignaturePhoto } from '@/components/islands/sign-pdf/signature-image';

/** A checkerboard behind a preview, so what is transparent shows as transparent. */
export const CHECKERBOARD = {
  backgroundColor: '#ffffff',
  backgroundImage: 'repeating-conic-gradient(#e4e4e7 0% 25%, #ffffff 0% 50%)',
  backgroundSize: '16px 16px',
};

export interface InkSettings {
  sensitivity: number;
  black: boolean;
}

/**
 * Takes the paper out of a prepared photo, again whenever a setting moves
 * (shared by Sign PDF's Upload tab and Signature to Transparent PNG).
 *
 * One request at a time: while one runs, only the latest settings wait, so a
 * dragged slider never builds up a queue. A new photo starts a new generation:
 * answers for the old one are dropped.
 *
 * `inkFor` names the settings the shown `ink` was made with ("50", "70-black").
 */
export function useInkExtraction(
  extractor: RefObject<InkExtractor | null>,
  photo: SignaturePhoto | null,
  enabled: boolean,
  { sensitivity, black }: InkSettings,
) {
  const [ink, setInk] = useState<RgbaImage | null>(null);
  const [inkFor, setInkFor] = useState('');
  const [working, setWorking] = useState(false);

  // (Declared first, so it runs before the cleaning effect below.)
  const generation = useRef(0);
  const queued = useRef<InkSettings | null>(null);
  useEffect(() => {
    generation.current++;
    queued.current = null;
  }, [photo]);

  const running = useRef(-1);
  useEffect(() => {
    if (!photo || !enabled || !extractor.current) return;
    const gen = generation.current;
    queued.current = { sensitivity, black };
    setWorking(true);
    if (running.current === gen) return;
    running.current = gen;
    void (async () => {
      while (queued.current && gen === generation.current) {
        const options = queued.current;
        queued.current = null;
        let result: RgbaImage | null;
        try {
          result = (await extractor.current?.extract(options)) ?? null;
        } catch {
          result = null;
        }
        if (gen === generation.current && !queued.current) {
          setInk(result);
          setInkFor(`${options.sensitivity}${options.black ? '-black' : ''}`);
          setWorking(false);
        }
      }
      if (running.current === gen) running.current = -1;
    })();
  }, [photo, enabled, sensitivity, black, extractor]);

  return { ink, inkFor, working, setInk, setWorking };
}
