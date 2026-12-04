import type { WatermarkPreset } from '@/components/islands/watermark-pdf/WatermarkPdfTool';

/**
 * The presets behind the "watermark an ID copy" task pages. Each opens Watermark
 * PDF on a sentence "<purpose> — <who it is for> — <date>", tiled and see-through
 * so it crosses every part of the page. Only the wording of the prompt differs.
 */
const BASE = {
  purpose: 'For verification only',
  fontSize: 22,
  opacity: 35,
  rotation: -30,
  spacing: 40,
} as const;

export const ID_WATERMARK_PRESETS: Record<string, WatermarkPreset> = {
  'watermark-id-copy': {
    ...BASE,
    recipientLabel: 'Who is this copy for?',
    recipientPlaceholder: 'e.g. ABC Bank, or Mr Sharma (landlord)',
  },
  'aadhaar-copy-watermark': {
    ...BASE,
    recipientLabel: 'Who are you giving this Aadhaar copy to?',
    recipientPlaceholder: 'e.g. ABC Bank KYC, or flat rental',
  },
  'passport-copy-watermark': {
    ...BASE,
    recipientLabel: 'Who is this passport copy for?',
    recipientPlaceholder: 'e.g. XYZ Travel, or the landlord',
  },
};

/** Said on every one of these pages, above the tool. */
export const ID_WATERMARK_NOTE =
  'A watermark across the copy makes it harder to reuse for something else and shows who it was meant for. It does not stop anyone from misusing it, and nobody requires or accepts it as proof. Your original is not changed.';

/** "Hide the digits first": the link (the words) and what follows it, above the tool. */
export const HIDE_DIGITS_HREF = '/black-out-image/';
export const HIDE_DIGITS_LINK_TEXT = 'Hide the digits first';
const HIDE_DIGITS_TAIL =
  ' if the recipient does not need the whole number, black it out in your photo before you watermark it. This is your own precaution, not an official masked copy.';
export const HIDE_DIGITS_TAILS: Record<string, string> = {
  'watermark-id-copy': HIDE_DIGITS_TAIL,
  'passport-copy-watermark': HIDE_DIGITS_TAIL,
  'aadhaar-copy-watermark':
    ' UIDAI suggests masking the first 8 digits of an Aadhaar number. Black them out in your photo before you watermark it. This is your own precaution, not an official masked Aadhaar.',
};
