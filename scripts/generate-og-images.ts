/**
 * Build-time OG image generator.
 * Generates a 1200×630 PNG for each tool page using satori (SVG) + sharp (PNG).
 *
 * Run:  npx tsx scripts/generate-og-images.ts
 */
import satori from 'satori';
import sharp from 'sharp';
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'fs';
import { join, dirname } from 'path';
import { fileURLToPath } from 'url';
import { TOOLS } from '../src/lib/tools-registry.ts';
import { LANDING_PAGES } from '../src/lib/landing-pages.ts';
import { GUIDES } from '../src/lib/guides.ts';

const __dirname = dirname(fileURLToPath(import.meta.url));
const OUT_DIR = join(__dirname, '..', 'public', 'og');
// satori reads TTF/OTF/WOFF only — not WOFF2, and not variable fonts — so the
// site's own public/fonts/inter-variable.woff2 can't be used here. These static
// cuts come from the @fontsource/inter devDependency.
const FONT_DIR = join(__dirname, '..', 'node_modules', '@fontsource', 'inter', 'files');
const FONT_WEIGHTS = [400, 600, 700, 800] as const;
const fonts = FONT_WEIGHTS.map((weight) => ({
  name: 'Inter',
  data: readFileSync(join(FONT_DIR, `inter-latin-${weight}-normal.woff`)),
  weight,
  style: 'normal' as const,
}));

if (!existsSync(OUT_DIR)) mkdirSync(OUT_DIR, { recursive: true });

const CATEGORY_COLORS: Record<string, string> = {
  pdf: '#1A56DB',
  image: '#7C3AED',
};

/**
 * The line beside the category badge. View-Once Image and its task pages are
 * the only pages that upload anything (the encrypted image or note), so they cannot
 * claim that nothing is uploaded.
 */
function taglineFor(slug: string): string {
  if (slug.startsWith('guide-')) return 'Encrypted in Your Browser · Link Opens Once';
  const page = LANDING_PAGES.find((l) => l.slug === slug);
  return ['view-once-image', 'one-time-note'].includes(slug) || ['view-once-image', 'one-time-note'].includes(page?.baseSlug ?? '')
    ? 'Encrypted in Your Browser · Link Opens Once'
    : 'Your Files Stay in Your Browser';
}

async function generateOgImage(slug: string, name: string, description: string, category: string): Promise<void> {
  const accent = CATEGORY_COLORS[category] ?? '#1A56DB';
  const categoryLabel = category === 'pdf' ? 'PDF Tools' : category === 'guide' ? 'Guide' : 'Image Tools';

  const svg = await satori(
    {
      type: 'div',
      props: {
        style: {
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          width: '1200px',
          height: '630px',
          background: '#0F172A',
          padding: '60px',
          fontFamily: 'Inter',
        },
        children: [
          // Top: category badge
          {
            type: 'div',
            props: {
              style: {
                display: 'flex',
                alignItems: 'center',
                gap: '10px',
              },
              children: [
                {
                  type: 'div',
                  props: {
                    style: {
                      background: accent,
                      color: '#fff',
                      fontSize: '14px',
                      fontWeight: 600,
                      padding: '6px 14px',
                      borderRadius: '100px',
                      letterSpacing: '0.05em',
                      textTransform: 'uppercase',
                    },
                    children: categoryLabel,
                  },
                },
                {
                  type: 'div',
                  props: {
                    style: { color: '#475569', fontSize: '14px' },
                    children: taglineFor(slug),
                  },
                },
              ],
            },
          },
          // Middle: tool name + description
          {
            type: 'div',
            props: {
              style: { display: 'flex', flexDirection: 'column', gap: '16px' },
              children: [
                {
                  type: 'div',
                  props: {
                    style: {
                      fontSize: '64px',
                      fontWeight: 700,
                      color: '#F1F5F9',
                      lineHeight: 1.1,
                      letterSpacing: '-0.02em',
                    },
                    children: name,
                  },
                },
                {
                  type: 'div',
                  props: {
                    style: {
                      fontSize: '24px',
                      color: '#94A3B8',
                      lineHeight: 1.4,
                      maxWidth: '800px',
                    },
                    children: description,
                  },
                },
              ],
            },
          },
          // Bottom: Docukit branding
          {
            type: 'div',
            props: {
              style: {
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              },
              children: [
                {
                  type: 'div',
                  props: {
                    style: {
                      fontSize: '20px',
                      fontWeight: 700,
                      color: '#F1F5F9',
                    },
                    children: 'Docukit',
                  },
                },
                {
                  type: 'div',
                  props: {
                    style: { fontSize: '16px', color: '#475569' },
                    children: 'docukit.uk',
                  },
                },
              ],
            },
          },
        ],
      },
    },
    {
      width: 1200,
      height: 630,
      fonts,
    }
  );

  const pngBuffer = await sharp(Buffer.from(svg)).png().toBuffer();
  const outPath = join(OUT_DIR, `${slug}.png`);
  writeFileSync(outPath, pngBuffer);
  console.log(`✓  ${slug}.png`);
}

// Also generate default OG image
async function generateDefault(): Promise<void> {
  const svg = await satori(
    {
      type: 'div',
      props: {
        style: {
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          width: '1200px',
          height: '630px',
          background: '#0F172A',
          gap: '24px',
          fontFamily: 'Inter',
        },
        children: [
          {
            type: 'div',
            props: {
              style: { fontSize: '80px', fontWeight: 800, color: '#F1F5F9', letterSpacing: '-0.03em' },
              children: 'Docukit',
            },
          },
          {
            type: 'div',
            props: {
              style: { fontSize: '28px', color: '#94A3B8', textAlign: 'center', maxWidth: '800px' },
              children: 'Private tools. Nothing leaves your browser unless you send a link.',
            },
          },
          {
            type: 'div',
            props: {
              style: {
                fontSize: '16px',
                color: '#475569',
                marginTop: '16px',
              },
              children: 'docukit.uk',
            },
          },
        ],
      },
    },
    {
      width: 1200,
      height: 630,
      fonts,
    }
  );

  const pngBuffer = await sharp(Buffer.from(svg)).png().toBuffer();
  writeFileSync(join(__dirname, '..', 'public', 'og-default.png'), pngBuffer);
  console.log('✓  og-default.png');
}

// The share image for /view/<id> and /note/<id> links. It is the same for every
// link and says nothing about what is inside, so a pasted preview reveals nothing.
async function generatePrivateLink(): Promise<void> {
  const text = (children: string, style: Record<string, string | number>) => ({ type: 'div', props: { style, children } });
  const svg = await satori(
    {
      type: 'div',
      props: {
        style: {
          display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
          width: '1200px', height: '630px', background: '#0F172A', gap: '24px', fontFamily: 'Inter',
        },
        children: [
          text('Docukit', { fontSize: '40px', fontWeight: 800, color: '#94A3B8', letterSpacing: '-0.02em' }),
          text('A private link', { fontSize: '84px', fontWeight: 800, color: '#F1F5F9', letterSpacing: '-0.03em' }),
          text('Opens once. Encrypted in your browser.', { fontSize: '34px', color: '#94A3B8', textAlign: 'center', maxWidth: '900px' }),
        ],
      },
    },
    { width: 1200, height: 630, fonts },
  );
  const pngBuffer = await sharp(Buffer.from(svg)).png().toBuffer();
  writeFileSync(join(__dirname, '..', 'public', 'og', 'private-link.png'), pngBuffer);
  console.log('✓  private-link.png');
}

(async () => {
  // Slugs on the command line limit the run to those pages ("private-link" is the neutral link-preview image).
  const only = process.argv.slice(2);
  const pages = [...TOOLS, ...LANDING_PAGES].filter((p) => only.length === 0 || only.includes(p.slug));
  console.log(`Generating OG images for ${pages.length} pages…`);
  for (const tool of pages) {
    // One-Time Note is named for the task it does, so its share image leads with that.
    await generateOgImage(tool.slug, tool.slug === 'one-time-note' ? tool.h1 : tool.name, tool.shortDescription, tool.category);
  }
  for (const guide of GUIDES) {
    if (only.length > 0 && !only.includes(`guide-${guide.slug}`)) continue;
    await generateOgImage(`guide-${guide.slug}`, guide.h1, guide.description, 'guide');
  }
  if (only.length === 0) await generateDefault();
  if (only.length === 0 || only.includes('private-link')) await generatePrivateLink();
  console.log('\nDone.');
})();
