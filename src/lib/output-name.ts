/**
 * One naming rule for everything a tool saves: keep the visitor's own name and
 * end it with ONE readable suffix for the last step. A suffix an earlier tool
 * added is replaced, not stacked:
 *
 *   contract.pdf           → Redact   → contract-redacted.pdf
 *   contract-redacted.pdf  → Compress → contract-compressed.pdf
 *   contract-signed.pdf    → Sign     → contract-signed.pdf   (never -signed-signed)
 */

/** What our tools add to a name: "-redacted", "-part2", "-1200x1600". */
const TOOL_SUFFIX =
  /[-_](?:signed|merged|organi[sz]ed|edited|redacted|numbered|compressed|protected|clean|cropped|watermarked|converted|signature|unlocked|locked|covered|resized|split|images|part\d+|\d{1,5}x\d{1,5})$/i;

/** The name without its extension (only a real extension: ".png" alone has none). */
function withoutExtension(name: string): string {
  return name.replace(/\.[^./\\]+$/, '');
}

/** The visitor's own base name: no extension, no suffix one of our tools added. */
export function baseNameOf(fileName: string, fallback = 'document'): string {
  let base = withoutExtension(fileName.replace(/^.*[\\/]/, ''));
  for (let i = 0; i < 8; i++) {
    const next = base.replace(TOOL_SUFFIX, '');
    if (next === base || next === '') break;
    base = next;
  }
  return base || fallback;
}

/** `contract-redacted.pdf` + "compressed" + "pdf" → `contract-compressed.pdf`. */
export function suffixedName(inputName: string, suffix: string, ext: string, fallback = 'document'): string {
  const base = baseNameOf(inputName, fallback);
  // Already named for this step ("signature.png", "locked.jpg"): do not say it twice.
  if (base.toLowerCase() === suffix.toLowerCase()) return `${base}.${ext}`;
  return `${base}-${suffix}.${ext}`;
}

/** The name with a new extension and no suffix: `IMG_5530-clean.jpg` → `IMG_5530.pdf`. */
export function renamedWithExtension(inputName: string, ext: string, fallback = 'document'): string {
  return `${baseNameOf(inputName, fallback)}.${ext}`;
}
