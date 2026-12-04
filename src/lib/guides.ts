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
    title: 'View Once on WhatsApp vs a View-Once Link: What Each Can Stop | Docukit',
    description:
      'What WhatsApp View Once does, what it cannot stop, how a view-once link works instead, and when to use which. With sources.',
    h1: 'View Once on WhatsApp vs a view-once link: what each can and cannot stop',
    datePublished: '2026-12-04',
    dateModified: '2026-12-04',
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
];

export const getGuideBySlug = (slug: string) => GUIDES.find((g) => g.slug === slug);
