/**
 * "Next?" suggestions for the result screen: after a tool finishes, which tools
 * make sense for the same file. Tool ids are the slugs in `tools-registry.ts`.
 *
 * `primary` become the (up to three) buttons, `more` sit behind "More". Tools
 * that are absent from this map offer nothing (Protect, Lock Image, PDF to
 * Image, View-Once, Signature to PNG).
 */
import { getToolBySlug } from './tools-registry';

export type HandoffKind = 'pdf' | 'image';

/** What each destination is called on a button: the task, not the tool. */
export const CHIP_LABEL: Record<string, string> = {
  'merge-pdf': 'Merge with other PDFs',
  'split-pdf': 'Split or extract pages',
  'compress-pdf': 'Make it smaller',
  'rearrange-pdf-pages': 'Rearrange or rotate pages',
  'sign-pdf': 'Sign it',
  'digital-signature-pdf': 'Add a digital signature',
  'protect-pdf': 'Add a password',
  'unlock-pdf': 'Remove its password',
  'image-to-pdf': 'Turn it into a PDF',
  'watermark-pdf': 'Add a watermark',
  'edit-pdf': 'Edit it',
  'add-page-numbers': 'Add page numbers',
  'crop-pdf': 'Crop pages',
  'redact-pdf': 'Black out private details',
  'remove-pdf-metadata': 'Remove hidden details',
  'compress-image': 'Make it smaller',
  'resize-image': 'Resize it',
  'convert-image': 'Change its format',
  'lock-image': 'Lock it with a password',
  'remove-photo-location': 'Remove its location',
  'black-out-image': 'Blur or black out parts',
};

interface Suggestion {
  primary: string[];
  more?: string[];
}

export const HANDOFF_SUGGESTIONS: Record<string, Suggestion> = {
  // PDF tools
  'image-to-pdf': { primary: ['merge-pdf', 'compress-pdf', 'rearrange-pdf-pages'], more: ['edit-pdf', 'add-page-numbers'] },
  'merge-pdf': { primary: ['rearrange-pdf-pages', 'add-page-numbers', 'compress-pdf'], more: ['redact-pdf', 'split-pdf'] },
  'rearrange-pdf-pages': { primary: ['edit-pdf', 'add-page-numbers', 'compress-pdf'], more: ['merge-pdf', 'split-pdf'] },
  'split-pdf': { primary: ['crop-pdf', 'watermark-pdf', 'compress-pdf'], more: ['merge-pdf'] },
  'crop-pdf': { primary: ['watermark-pdf', 'compress-pdf', 'sign-pdf'], more: ['merge-pdf'] },
  'edit-pdf': { primary: ['redact-pdf', 'sign-pdf', 'add-page-numbers'], more: ['compress-pdf'] },
  'redact-pdf': { primary: ['add-page-numbers', 'compress-pdf', 'remove-pdf-metadata'], more: ['protect-pdf'] },
  'add-page-numbers': { primary: ['watermark-pdf', 'compress-pdf', 'sign-pdf'], more: ['protect-pdf'] },
  'watermark-pdf': { primary: ['sign-pdf', 'compress-pdf', 'protect-pdf'], more: ['merge-pdf'] },
  'compress-pdf': { primary: ['protect-pdf', 'merge-pdf', 'remove-pdf-metadata'], more: ['digital-signature-pdf'] },
  'remove-pdf-metadata': { primary: ['protect-pdf', 'compress-pdf'] },
  'sign-pdf': { primary: ['digital-signature-pdf', 'protect-pdf', 'compress-pdf'] },
  'digital-signature-pdf': { primary: ['protect-pdf'] },
  'unlock-pdf': { primary: ['redact-pdf', 'edit-pdf', 'compress-pdf'], more: ['merge-pdf'] },
  // Image tools
  'resize-image': { primary: ['compress-image', 'image-to-pdf', 'lock-image'] },
  'black-out-image': { primary: ['remove-photo-location', 'resize-image', 'compress-image'], more: ['image-to-pdf'] },
  'remove-photo-location': { primary: ['black-out-image', 'resize-image', 'compress-image'], more: ['image-to-pdf'] },
  'compress-image': { primary: ['image-to-pdf', 'lock-image'] },
  'convert-image': { primary: ['compress-image', 'image-to-pdf'], more: ['resize-image'] },
};

export interface Chip {
  slug: string;
  label: string;
  href: string;
}

/** The result's kind from its MIME type: a PDF, or a picture a picture tool can open. */
export function kindOfType(type: string): HandoffKind | null {
  if (type === 'application/pdf') return 'pdf';
  if (/^image\/(jpeg|png|webp|avif|bmp|gif)$/.test(type)) return 'image';
  return null;
}

const chip = (slug: string): Chip | null => {
  if (!getToolBySlug(slug) || !CHIP_LABEL[slug]) return null;
  return { slug, label: CHIP_LABEL[slug], href: `/${slug}/` };
};

/** The buttons and the "More" list for a tool's result, empty if it suggests nothing. */
export function suggestionsFor(fromSlug: string, type: string): { primary: Chip[]; more: Chip[] } {
  const entry = HANDOFF_SUGGESTIONS[fromSlug];
  const kind = kindOfType(type);
  if (!entry || !kind) return { primary: [], more: [] };
  const fits = (slug: string) => {
    // A picture tool takes pictures and Image to PDF; a PDF tool takes a PDF.
    const tool = getToolBySlug(slug);
    if (!tool) return false;
    if (kind === 'pdf') return tool.category === 'pdf' && slug !== 'image-to-pdf';
    return tool.category === 'image' || slug === 'image-to-pdf';
  };
  const pick = (slugs: string[]) => slugs.filter(fits).map(chip).filter((c): c is Chip => c !== null);
  return { primary: pick(entry.primary), more: pick(entry.more ?? []) };
}

/**
 * A line of advice shown on the card in the tool that must come last. Keyed by
 * the destination's slug.
 */
export const DO_THIS_LAST: Record<string, string> = {
  'digital-signature-pdf':
    'Do this last: a digital signature covers the file exactly as it is now, so changing the file afterwards removes it.',
  'remove-pdf-metadata':
    'Do this last: Page numbers, Watermark, Edit and similar tools write their own document details when they save, so run them first.',
  'protect-pdf':
    'Do this last: the other tools here need the password removed (Unlock PDF) before they can change a protected file.',
};
