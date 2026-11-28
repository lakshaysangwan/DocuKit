/**
 * Photo and signature rules for Indian exam and recruitment forms.
 *
 * Every number here was read from the official notice named beside it (checked
 * 28 November 2026). A rule the notice does not state is left out, never
 * guessed: where a notice gives no pixel size, the preset says so and only
 * shrinks a large photo so it can fit the file size.
 *
 * Each exam is a task page ("<exam> photo and signature size") that opens the
 * Resize Image tool with these presets. The tool resizes, then lowers the JPEG
 * quality until the file fits the maximum; it cannot raise a file to a minimum,
 * so it reports a file that is under it instead.
 */

export interface FormPreset {
  id: 'photo' | 'signature';
  label: string;
  /** Exact output size the notice states, in pixels. */
  width?: number;
  height?: number;
  /** No pixel size in the notice: shrink to at most this on the long side (never enlarge). */
  maxSide?: number;
  /** The notice's file size range, in KB. */
  minKb: number;
  maxKb: number;
  /** Photographs are cropped to the frame (drag to choose); a signature is kept whole on white. */
  fit: 'fit' | 'cover';
  /** One line on what the notice states for pixels, shown under the preset. */
  pixelsNote: string;
}

export interface ExamPhotoSpec {
  /** Slug of the task page (in landing-pages.ts). */
  slug: string;
  exam: string;
  /** The document read, and its date. */
  noticeName: string;
  asOf: string;
  sourceUrl: string;
  presets: FormPreset[];
  /** Other rules the notice states, in the notice's own terms. */
  rules: string[];
}

export const NOTICE_LINE = 'Check the latest official notice before you submit: requirements change.';

export const EXAM_PHOTO_SPECS: ExamPhotoSpec[] = [
  {
    slug: 'ibps-photo-signature-size',
    exam: 'IBPS (CRP RRBs XIV)',
    noticeName: 'IBPS notification CRP RRBs XIV, guidelines for scanning and uploading',
    asOf: 'September 2025',
    sourceUrl: 'https://www.ibps.in/wp-content/uploads/CRP-RRBs-XIV_Final_AD-19.9.25.pdf',
    presets: [
      {
        id: 'photo', label: 'Photograph', width: 200, height: 230, minKb: 20, maxKb: 50, fit: 'cover',
        pixelsNote: '200 × 230 pixels (the notice calls this preferred).',
      },
      {
        id: 'signature', label: 'Signature', width: 140, height: 60, minKb: 10, maxKb: 20, fit: 'fit',
        pixelsNote: '140 × 60 pixels (the notice calls this preferred).',
      },
    ],
    rules: [
      'Photograph: recent passport-style colour picture on a light-coloured, preferably white, background.',
      'Signature: sign on white paper with a black ink pen. A signature in capital letters is not accepted.',
    ],
  },
  {
    slug: 'upsc-photo-signature-size',
    exam: 'UPSC (online application)',
    noticeName: 'UPSC instructions for uploading the photo and signature (the document carries no date)',
    asOf: '28 November 2026',
    sourceUrl: 'https://upsconline.nic.in/ngrp/assets/PDF/instruction-photo-signature-upload-upsc.pdf',
    presets: [
      {
        id: 'photo', label: 'Photograph', maxSide: 800, minKb: 20, maxKb: 200, fit: 'cover',
        pixelsNote: 'The document gives no pixel size for the photo. This preset only shrinks a large photo to 800 pixels on its long side.',
      },
      {
        id: 'signature', label: 'Signature (three signatures)', maxSide: 500, minKb: 20, maxKb: 100, fit: 'fit',
        pixelsNote: 'The document says 350 to 500 pixels without saying which side. This preset shrinks the image to 500 pixels on its long side.',
      },
    ],
    rules: [
      'Photograph: colour JPG, face covering at least three quarters of the photo, plain white background, both ears visible.',
      'Signature: sign three times, one below the other, on plain white paper in black ink, and scan all three in one JPG image.',
    ],
  },
  {
    slug: 'jee-main-photo-signature-size',
    exam: 'JEE (Main) 2027',
    noticeName: 'NTA Information Bulletin, JEE (Main) 2027, applications from 24 October 2026',
    asOf: 'October 2026',
    sourceUrl: 'https://cdnbbsr.s3waas.gov.in/s3f8e59f4b2fe7c5705bf878bbd494ccdf/uploads/2026/10/202610241890224107.pdf',
    presets: [
      {
        id: 'photo', label: 'Photograph', maxSide: 800, minKb: 10, maxKb: 200, fit: 'cover',
        pixelsNote: 'The bulletin gives no pixel size. This preset only shrinks a large photo to 800 pixels on its long side.',
      },
      {
        id: 'signature', label: 'Signature', maxSide: 500, minKb: 10, maxKb: 100, fit: 'fit',
        pixelsNote: 'The bulletin gives no pixel size. This preset only shrinks a large image to 500 pixels on its long side.',
      },
    ],
    rules: [
      'Photograph: recent passport-size photo in colour, with 80% of the face (including ears, without a mask) visible, against a white background.',
      'Both files are JPG/JPEG. Candidates also capture a live photograph on the portal.',
    ],
  },
  {
    slug: 'neet-ug-photo-signature-size',
    exam: 'NEET (UG) 2026',
    noticeName: 'NTA Information Bulletin, NEET (UG) 2026, applications from 8 February 2026',
    asOf: 'February 2026',
    sourceUrl: 'https://cdnbbsr.s3waas.gov.in/s37bc1ec1d9c3426357e69acd5bf320061/uploads/2026/02/20260208939209382.pdf',
    presets: [
      {
        id: 'photo', label: 'Photograph', maxSide: 800, minKb: 10, maxKb: 200, fit: 'cover',
        pixelsNote: 'The bulletin gives no pixel size. This preset only shrinks a large photo to 800 pixels on its long side.',
      },
      {
        id: 'signature', label: 'Signature', maxSide: 500, minKb: 10, maxKb: 100, fit: 'fit',
        pixelsNote: 'The bulletin gives no pixel size. This preset only shrinks a large image to 500 pixels on its long side.',
      },
    ],
    rules: [
      'Photograph: recent passport-size photo taken after 1 January 2026, colour or black and white, with 80% of the image the candidate’s face (without a mask, ears visible), against a white background.',
      'Both files are JPG/JPEG. The same bulletin lists other documents, such as certificates, with different limits.',
    ],
  },
  {
    slug: 'ssc-signature-size',
    exam: 'SSC Constable (GD) 2026',
    noticeName: 'SSC notice, Constable (GD) in CAPFs, SSF and Rifleman (GD) in Assam Rifles Examination, 2026',
    asOf: '1 December 2025',
    sourceUrl: 'https://ssc.gov.in/api/attachment/uploads/masterData/NoticeBoards/notice_01122025.pdf',
    presets: [
      {
        id: 'signature', label: 'Signature', width: 709, height: 236, minKb: 10, maxKb: 20, fit: 'fit',
        pixelsNote: 'The notice gives about 6.0 cm × 2.0 cm at 300 DPI, which is about 709 × 236 pixels.',
      },
    ],
    rules: [
      'Signature: JPEG, horizontally aligned. Blurred or miniature signatures are rejected.',
      'The photograph for this examination is captured live in the application, so there is nothing to resize for it.',
    ],
  },
];

export const getExamSpec = (slug: string) => EXAM_PHOTO_SPECS.find((s) => s.slug === slug);

/**
 * The largest file, in bytes, that is within `maxKb` however a portal counts a
 * KB (1000 or 1024 bytes): the lower count is used.
 */
export const maxBytesFor = (maxKb: number) => Math.round(maxKb * 1000);
/** The smallest file that reaches `minKb` however a portal counts a KB: the higher count is used. */
export const minBytesFor = (minKb: number) => Math.round(minKb * 1024);

export type RangeVerdict = 'within' | 'under' | 'over';

export function rangeVerdict(bytes: number, minKb: number, maxKb: number): RangeVerdict {
  if (bytes > maxBytesFor(maxKb)) return 'over';
  if (bytes < minBytesFor(minKb)) return 'under';
  return 'within';
}

/** `w × h` shrunk to fit `maxSide` on its long side, keeping proportions; never enlarged. */
export function fitWithin(w: number, h: number, maxSide: number): { width: number; height: number } {
  const scale = Math.min(1, maxSide / Math.max(w, h));
  return { width: Math.max(1, Math.round(w * scale)), height: Math.max(1, Math.round(h * scale)) };
}
