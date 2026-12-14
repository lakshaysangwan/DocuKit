/**
 * Guides: short written pages under /guides/<slug>/. Add an entry here, a page at
 * src/pages/guides/<slug>.astro that wraps its text in GuideLayout, and run
 * `npm run generate:og` for the share image. The footer, the sitemap and the OG
 * script all read this list.
 */
export interface GuideDef {
  slug: string;
  /** Link text (footer, cross-links). */
  name: string;
  title: string;
  description: string;
  h1: string;
  /** ISO dates, used for Article JSON-LD. */
  datePublished: string;
  dateModified: string;
}

export const GUIDES: GuideDef[] = [
  {
    slug: 'whatsapp-view-once-vs-view-once-link',
    name: 'WhatsApp View Once vs a view-once link',
    title: 'Is WhatsApp View Once Safe? What It Cannot Stop | Docukit',
    description:
      'Is WhatsApp View Once safe? What it does, when you can tell a photo was opened, what it cannot stop, and how a view-once link differs. With sources.',
    h1: 'View Once on WhatsApp vs a view-once link: what each can and cannot stop',
    datePublished: '2026-12-04',
    dateModified: '2026-12-04',
  },
  {
    slug: 'can-someone-save-a-view-once-photo',
    name: 'Can someone save a view-once photo?',
    title: 'Can Someone Save a View-Once Photo? What Cannot Be Stopped | Docukit',
    description:
      'A view-once or self-destructing photo can still be saved by screenshot, screen recording or a second camera. What a one-open link does stop, and what helps.',
    h1: 'Can someone save a view-once photo? What no tool can stop',
    datePublished: '2026-12-15',
    dateModified: '2026-12-15',
  },
  {
    slug: 'how-to-tell-if-a-view-once-photo-was-opened',
    name: 'How to tell if a view-once photo was opened',
    title: 'How to Tell if a View-Once Photo Was Opened | Docukit',
    description:
      'Can you tell if someone opened your view-once photo? What WhatsApp shows, what a one-open link cannot show, and how to find out without wasting the view.',
    h1: 'How to tell if a view-once photo was opened',
    datePublished: '2026-12-15',
    dateModified: '2026-12-15',
  },
  {
    slug: 'jpg-vs-png',
    name: 'JPG vs PNG',
    title: "JPG vs PNG: What's the Difference and Which Should You Use? | Docukit",
    description:
      'What separates JPG from PNG: lossy vs lossless compression, transparency, file size, and which one to pick for photos, screenshots, logos and forms.',
    h1: "JPG vs PNG: what's the difference and which should you use?",
    datePublished: '2026-12-04',
    dateModified: '2026-12-04',
  },
  {
    slug: 'permanently-redact-pdf',
    name: 'Permanently redact a PDF',
    title: 'How to Permanently Redact a PDF (and Check It Worked) | Docukit',
    description:
      'Why a black box or highlight does not remove text from a PDF, what real redaction does, how to redact step by step, and how to check the result.',
    h1: 'How to permanently redact a PDF (and check it worked)',
    datePublished: '2026-12-05',
    dateModified: '2026-12-05',
  },
];

export const getGuideBySlug = (slug: string) => GUIDES.find((g) => g.slug === slug);
