import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { relockOutput } from '@/lib/pdf/locked-pdf';
import DropZone from '@/components/islands/shared/DropZone';
import NextStep from '@/components/islands/shared/NextStep';
import ToolWorkspace from '@/components/islands/workspace/ToolWorkspace';
import ActionBar from '@/components/islands/workspace/ActionBar';
import WorkspaceFileBar from '@/components/islands/workspace/WorkspaceFileBar';
import PageViewer, { type PageFrame } from '@/components/islands/workspace/PageViewer';
import PageRail from '@/components/islands/workspace/PageRail';
import { OverlayBox, OverlayLayer, type OverlayChangePhase } from '@/components/islands/workspace/OverlayLayer';
import { useToolRun } from '@/components/islands/workspace/use-tool-run';
import WatermarkPreview from './WatermarkPreview';
import { usePdfDocument } from '@/hooks/use-pdf-document';
import { useMediaQuery } from '@/hooks/use-media-query';
import { PHONE_QUERY } from '@/lib/viewport';
import { PDF_IMAGE_ACCEPT, prepareOverlayImage, type EmbedMime } from '@/lib/image-for-pdf';
import { checkPages } from '@/lib/split-plan';
import { notifyPdfLoadError } from '@/lib/notify';
import { downloadBlob } from '@/lib/download';
import { suffixedName } from '@/lib/output-name';
import { formatBytes, cn } from '@/lib/utils';
import {
  DEFAULT_FONT_SIZE,
  DEFAULT_MARGIN,
  DEFAULT_SPACING,
  WATERMARK_POSITIONS,
  clampCentre,
  layoutWatermark,
  turnedExtent,
  watermarkedPages,
  type WatermarkApplyTo,
  type WatermarkCentre,
  type WatermarkLayoutOptions,
  type WatermarkPosition,
  type WatermarkPositionChoice,
} from '@/lib/watermark-layout';
import type { PageGeometry, RectNorm } from '@/lib/pdf/page-geometry';
import { MM_PER_PT } from '@/lib/sign/placement';
import { WATERMARK_FONTS, unsupportedChars, type WatermarkFont } from '@/lib/watermark-fonts';
import type { WatermarkOptions } from '@/types/worker-messages';

/**
 * Watermark PDF, in the shared workspace.
 *
 * Any page is shown large with the watermark drawn on it from
 * `layoutWatermark` — the function the worker writes with — so the preview is
 * the file: the same boxes, the same turn about the same centre, on rotated
 * and cropped pages too. Pages outside "Apply to" are shown without it and
 * badged "Not watermarked". After a run the stage shows the real output, with
 * Before / After.
 */

type WatermarkType = 'text' | 'image';
type Placement = 'single' | 'tiled';

const ACCEPT = ['application/pdf'];

const POSITION_LABEL: Record<WatermarkPosition, string> = {
  'top-left': 'Top left',
  'top-center': 'Top centre',
  'top-right': 'Top right',
  'middle-left': 'Middle left',
  center: 'Centre',
  'middle-right': 'Middle right',
  'bottom-left': 'Bottom left',
  'bottom-center': 'Bottom centre',
  'bottom-right': 'Bottom right',
};

const APPLY_LABEL: Record<WatermarkApplyTo, string> = {
  all: 'All pages',
  odd: 'Odd pages',
  even: 'Even pages',
  range: 'Specific pages',
};

interface WatermarkImage {
  name: string;
  url: string;
  bytes: ArrayBuffer;
  mime: EmbedMime;
  width: number;
  height: number;
  reencoded: boolean;
  /** Shrunk because it was larger than a watermark needs. */
  shrunk: boolean;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const listPages = (pages: number[]) => {
  const n = pages.map((p) => p + 1);
  if (n.length <= 1) return `${n[0] ?? ''}`;
  if (n.length > 6) return `${n.slice(0, 5).join(', ')} and ${n.length - 5} more`;
  return `${n.slice(0, -1).join(', ')} and ${n[n.length - 1]}`;
};

const chip = (on: boolean) =>
  cn(
    'rounded-lg border px-3 py-1.5 text-xs transition-colors',
    on
      ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/5 text-[var(--color-primary)]'
      : 'border-[var(--color-border)] text-[var(--color-text-primary)] hover:border-[var(--color-primary)]/50',
  );
const sliderLabel = 'mb-1 flex justify-between text-xs text-[var(--color-text-secondary)]';
const heading = 'text-sm font-semibold text-[var(--color-text-primary)]';

interface MmFieldProps {
  label: string;
  testId: string;
  value: number | null;
  onCommit: (value: number) => void;
}

/** A millimetre field, as Sign PDF has. Shows what is typed while typing, the real value otherwise. */
function MmField({ label, testId, value, onCommit }: MmFieldProps) {
  const [draft, setDraft] = useState<string | null>(null);
  const id = useId();
  const shown = draft ?? (value === null ? '' : String(Math.round(value * 10) / 10));
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-1">
      <label htmlFor={id} className="text-xs text-[var(--color-text-secondary)]">
        {label}
      </label>
      <input
        id={id}
        type="number"
        inputMode="decimal"
        step="1"
        min="0"
        value={shown}
        disabled={value === null}
        data-testid={testId}
        onFocus={() => setDraft(shown)}
        onBlur={() => setDraft(null)}
        onChange={(e) => {
          setDraft(e.target.value);
          const parsed = Number.parseFloat(e.target.value);
          if (Number.isFinite(parsed)) onCommit(parsed);
        }}
        className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-2 py-1.5 text-sm tabular-nums text-[var(--color-text-primary)] outline-none focus:border-[var(--color-primary)] disabled:opacity-50"
      />
    </div>
  );
}

/** The centre of the (single) watermark on a page, as fractions of it; null when nothing is drawn. */
function centreOn(geometry: PageGeometry, options: WatermarkLayoutOptions): WatermarkCentre | null {
  const p = layoutWatermark(geometry, options).placements[0];
  return p ? { x: p.rect.x + p.rect.width / 2, y: p.rect.y + p.rect.height / 2 } : null;
}

/**
 * A task page opens the tool on a ready-made sentence: "<purpose> — <who it is for> — <date>",
 * tiled across the page. The visitor fills in who it is for; the date starts as today. The
 * text box stays editable, so the sentence is a starting point, not a limit.
 */
export interface WatermarkPreset {
  purpose: string;
  recipientLabel: string;
  recipientPlaceholder: string;
  fontSize: number;
  opacity: number;
  rotation: number;
  spacing: number;
}

export function todayText(): string {
  return new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function presetSentence(preset: WatermarkPreset, recipient: string, date: string): string {
  return [preset.purpose, recipient.trim(), date.trim()].filter(Boolean).join(' — ');
}

/** What the task pages' empty state takes: a PDF, or a photo of the ID (the same image types the image tools take). */
const ACCEPT_PDF_OR_PHOTO = [...ACCEPT, ...PDF_IMAGE_ACCEPT];

const isPdfFile = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

/**
 * `onPhoto` is given only by the ID-copy task pages. With it the empty state also takes a
 * photo, which is handed to `onPhoto` — the page then shows the photo tool instead. Plain
 * Watermark PDF never passes it and still takes PDFs only.
 */
export default function WatermarkPdfTool({
  preset,
  onPhoto,
}: { preset?: WatermarkPreset; onPhoto?: (photo: File) => void } = {}) {
  const [file, setFile] = useState<File | null>(null);
  const { status, doc, pageCount } = usePdfDocument(file);
  const [pageIndex, setPageIndex] = useState(0);

  const [type, setType] = useState<WatermarkType>('text');
  const [text, setText] = useState(preset ? presetSentence(preset, '', '') : 'CONFIDENTIAL');
  const [recipient, setRecipient] = useState('');
  const [dateText, setDateText] = useState('');
  const [font, setFont] = useState<WatermarkFont>('Helvetica-Bold');
  const [fontSize, setFontSize] = useState(preset?.fontSize ?? DEFAULT_FONT_SIZE);
  const [color, setColor] = useState('#000000');
  const [opacity, setOpacity] = useState(preset?.opacity ?? 30);
  const [rotation, setRotation] = useState(preset?.rotation ?? -45);
  const [placement, setPlacement] = useState<Placement>(preset ? 'tiled' : 'single');
  const [position, setPosition] = useState<WatermarkPositionChoice>('center');
  /** Where it was dragged to (used while `position` is `custom`), as fractions of the page. */
  const [centre, setCentre] = useState<WatermarkCentre>({ x: 0.5, y: 0.5 });
  /** The centre while a drag is under way: shown, not yet the position. */
  const [dragCentre, setDragCentre] = useState<WatermarkCentre | null>(null);
  const [boxSelected, setBoxSelected] = useState(false);
  const [positionNote, setPositionNote] = useState('');
  const [pageGeom, setPageGeom] = useState<{ doc: unknown; index: number; geom: PageGeometry } | null>(null);
  const [margin, setMargin] = useState(DEFAULT_MARGIN);
  const [spacing, setSpacing] = useState(preset?.spacing ?? DEFAULT_SPACING);
  const [imageScale, setImageScale] = useState(50);
  const [image, setImage] = useState<WatermarkImage | null>(null);
  const [imageError, setImageError] = useState<string | null>(null);
  const [imageReading, setImageReading] = useState(false);
  const [applyTo, setApplyTo] = useState<WatermarkApplyTo>('all');
  const [pageRangeText, setPageRangeText] = useState('');
  const [layer, setLayer] = useState<'front' | 'behind'>('front');
  const [compare, setCompare] = useState<'before' | 'after'>('after');

  const run = useToolRun<File>();
  const output = usePdfDocument(run.result);
  const wide = useMediaQuery('(min-width: 1024px)');
  const phone = useMediaQuery(PHONE_QUERY);
  const [optionsOpen, setOptionsOpen] = useState(false);

  const active = !!file;
  const done = run.phase === 'done' && !!run.result;
  const index = Math.min(pageIndex, Math.max(pageCount - 1, 0));

  useEffect(() => {
    if (status === 'error' || status === 'locked') {
      notifyPdfLoadError();
      setFile(null);
    }
  }, [status]);

  // The image's object URL lives as long as the image is chosen.
  useEffect(() => () => {
    if (image) URL.revokeObjectURL(image.url);
  }, [image]);

  const { invalidate } = run;
  /** Every change makes a result stale. */
  const change = useCallback(
    <T,>(set: (value: T) => void) =>
      (value: T) => {
        set(value);
        invalidate();
      },
    [invalidate],
  );

  // Today's date is read in the browser, so a page built days ago still shows today.
  useEffect(() => {
    if (!preset) return;
    const today = todayText();
    setDateText(today);
    setText(presetSentence(preset, '', today));
  }, [preset]);

  const editSentence = useCallback(
    (nextRecipient: string, nextDate: string) => {
      if (!preset) return;
      setRecipient(nextRecipient);
      setDateText(nextDate);
      setText(presetSentence(preset, nextRecipient, nextDate));
      invalidate();
    },
    [preset, invalidate],
  );

  const acceptFile = useCallback(
    (files: File[]) => {
      const next = files[0];
      if (!next) return;
      if (onPhoto && !isPdfFile(next)) {
        onPhoto(next);
        return;
      }
      invalidate();
      setFile(next);
      setPageIndex(0);
      setCompare('after');
    },
    [invalidate, onPhoto],
  );

  const removeFile = useCallback(() => {
    invalidate();
    setFile(null);
    setApplyTo('all');
    setPageRangeText('');
  }, [invalidate]);

  const imageInput = useRef<HTMLInputElement>(null);
  const chooseImage = useCallback(
    async (chosen: File | undefined) => {
      if (!chosen) return;
      setImageError(null);
      // A HEIC photo can take a few seconds to decode; say so meanwhile.
      setImageReading(true);
      try {
        const prepared = await prepareOverlayImage(chosen);
        const bytes = await prepared.blob.arrayBuffer();
        setImage({
          name: chosen.name,
          url: URL.createObjectURL(prepared.blob),
          bytes,
          mime: prepared.mime,
          width: prepared.width,
          height: prepared.height,
          reencoded: prepared.reencoded,
          shrunk: prepared.shrunk,
        });
        invalidate();
      } catch (err) {
        setImageError(err instanceof Error ? err.message : 'This image could not be read.');
      } finally {
        setImageReading(false);
      }
    },
    [invalidate],
  );

  /* ── What gets watermarked ───────────────────────────────────────────── */

  // Read strictly, like Split: a page that does not exist is an error, never dropped.
  const typedRange = useMemo(
    () => (applyTo === 'range' && pageCount > 0 ? checkPages(pageRangeText, pageCount) : null),
    [applyTo, pageRangeText, pageCount],
  );
  const rangeError = typedRange && !typedRange.ok ? typedRange.error : null;
  const range = useMemo(() => (typedRange && typedRange.ok ? typedRange.pages : []), [typedRange]);
  const targets = useMemo(() => watermarkedPages(applyTo, pageCount, range), [applyTo, pageCount, range]);
  const targetSet = useMemo(() => new Set(targets), [targets]);
  const onThisPage = targetSet.has(index);

  // While a drag is under way the watermark follows it; it becomes the position on release.
  const shownPosition: WatermarkPositionChoice = dragCentre ? 'custom' : position;
  const shownCentre = dragCentre ?? centre;
  const layoutOptions = useMemo<WatermarkLayoutOptions>(
    () => ({
      type,
      text,
      font,
      fontSize,
      imageWidthPx: image?.width,
      imageHeightPx: image?.height,
      imageScale: imageScale / 100,
      rotation,
      placement,
      position: shownPosition,
      centre: shownPosition === 'custom' ? shownCentre : undefined,
      margin,
      spacing,
    }),
    [type, text, font, fontSize, image, imageScale, rotation, placement, shownPosition, shownCentre, margin, spacing],
  );

  // The current page's size, for the millimetre fields.
  useEffect(() => {
    if (!doc || index >= doc.pageCount) return;
    let live = true;
    doc.geometry(index).then(
      (geom) => {
        if (live) setPageGeom({ doc, index, geom });
      },
      () => {},
    );
    return () => {
      live = false;
    };
  }, [doc, index]);
  const geometry = pageGeom && pageGeom.doc === doc && pageGeom.index === index ? pageGeom.geom : null;

  /* ── Position: presets, dragging, nudging, millimetres ──────────────── */

  const describeCentre = useCallback(
    (c: WatermarkCentre, geom: PageGeometry | null) =>
      geom
        ? `Watermark centre ${Math.round(c.x * geom.widthPt * MM_PER_PT)} mm from the left and ${Math.round(c.y * geom.heightPt * MM_PER_PT)} mm from the top of page ${index + 1}.`
        : '',
    [index],
  );

  /** Make a centre (fractions of the page) the custom position. */
  const placeAt = useCallback(
    (next: WatermarkCentre) => {
      const c = clampCentre(next);
      setCentre(c);
      setPosition('custom');
      setDragCentre(null);
      invalidate();
      return c;
    },
    [invalidate],
  );

  const choosePreset = useCallback(
    (p: WatermarkPosition) => {
      setPosition(p);
      setDragCentre(null);
      setPositionNote('');
      invalidate();
    },
    [invalidate],
  );

  const onBoxChange = useCallback(
    (rect: RectNorm, phase: OverlayChangePhase, source: 'pointer' | 'keyboard') => {
      const c = { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
      if (phase === 'preview') setDragCentre(clampCentre(c));
      else if (phase === 'cancel') setDragCentre(null);
      else {
        const placed = placeAt(c);
        if (source === 'keyboard') setPositionNote(describeCentre(placed, geometry));
      }
    },
    [placeAt, describeCentre, geometry],
  );

  // The centre the fields show: the custom one, or where the preset puts it on this page.
  const fieldCentre = geometry && placement === 'single' ? centreOn(geometry, layoutOptions) : null;
  const editMm = useCallback(
    (edit: { x?: number; y?: number }) => {
      if (!geometry || !fieldCentre) return;
      const c = placeAt({
        x: edit.x !== undefined ? edit.x / MM_PER_PT / geometry.widthPt : fieldCentre.x,
        y: edit.y !== undefined ? edit.y / MM_PER_PT / geometry.heightPt : fieldCentre.y,
      });
      setPositionNote(describeCentre(c, geometry));
    },
    [geometry, fieldCentre, placeAt, describeCentre],
  );

  const badChars = type === 'text' ? unsupportedChars(text) : [];

  /* ── The run ──────────────────────────────────────────────────────────── */

  const outputName = suffixedName(file?.name ?? 'document', 'watermarked', 'pdf');

  let disabledReason: string | null = null;
  if (status !== 'ready') disabledReason = 'Opening your PDF…';
  else if (type === 'text' && !text.trim()) disabledReason = 'Enter watermark text';
  else if (badChars.length > 0)
    disabledReason = `${badChars.slice(0, 3).join(' ')} cannot be written with the standard PDF fonts. Use Latin letters, numbers and punctuation.`;
  else if (type === 'image' && !image) disabledReason = 'Choose an image for the watermark';
  else if (rangeError) disabledReason = rangeError;
  else if (targets.length === 0) disabledReason = 'Type the pages to watermark, such as 1-3, 5, odd or last.';

  const apply = useCallback(() => {
    if (!file || !doc || disabledReason) return;
    const used = layoutOptions;
    const pages = targets;
    const imageUsed = type === 'image' ? image : null;
    void run.start(async (work) => {
      const geometries = await Promise.all(pages.map((i) => doc.geometry(i)));
      const buffer = await file.arrayBuffer();
      const imageBytes = imageUsed ? imageUsed.bytes.slice(0) : undefined;
      const options: WatermarkOptions = {
        ...used,
        color,
        opacity: opacity / 100,
        layer,
        imageBytes,
        imageMime: imageUsed?.mime,
        pages: pages.map((pageIndex, i) => ({ pageIndex, geometry: geometries[i] })),
      };
      const { port1, port2 } = new MessageChannel();
      try {
        const transfer: Transferable[] = [buffer, port2];
        if (imageBytes) transfer.push(imageBytes);
        const response = await work('pdf', { op: 'watermark', buffer, options, progressPort: port2 }, transfer);
        if (!response) return null;
        if (response.status === 'error') throw new Error(response.message || 'The watermark could not be added.');
        if (response.status !== 'success') throw new Error('The watermark could not be added.');
        setCompare('after');
        return await relockOutput(file, new File([response.result], outputName, { type: 'application/pdf' }));
      } finally {
        port1.close();
      }
    });
  }, [file, doc, disabledReason, layoutOptions, targets, type, image, color, opacity, layer, run, outputName]);

  const download = useCallback(() => {
    if (run.result) downloadBlob(run.result, run.result.name);
  }, [run.result]);

  /* ── The stage ────────────────────────────────────────────────────────── */

  const goToPage = useCallback(
    (next: number) => {
      if (next < 0 || next >= pageCount) return;
      setPageIndex(next);
    },
    [pageCount],
  );

  const showingOutput = done && compare === 'after' && !!output.doc;
  const viewerDoc = showingOutput ? output.doc : doc;

  const drawable = type === 'text' ? text.length > 0 : !!image;
  const running = run.phase === 'running';

  const renderOverlay = useCallback(
    (frame: PageFrame) => {
      if (!targetSet.has(frame.pageIndex)) return null;
      const layout = layoutWatermark(frame.geometry, layoutOptions);
      const single = placement === 'single' ? layout.placements[0] : undefined;
      // The handle to drag by: the upright box around the turned watermark, about the same centre.
      let handle: RectNorm | null = null;
      if (single && drawable) {
        const W = frame.geometry.widthPt;
        const H = frame.geometry.heightPt;
        const t = turnedExtent(layout.boxWidthPt, layout.boxHeightPt, single.rotation);
        const cx = single.rect.x + single.rect.width / 2;
        const cy = single.rect.y + single.rect.height / 2;
        handle = { x: cx - t.width / W / 2, y: cy - t.height / H / 2, width: t.width / W, height: t.height / H };
      }
      return (
        <>
          <WatermarkPreview
            frame={frame}
            layout={layout}
            type={type}
            text={text}
            font={font}
            fontSize={fontSize}
            color={color}
            opacity={opacity / 100}
            imageUrl={image?.url ?? null}
            layer={layer}
          />
          {handle && (
            // Clipped to the page: a watermark dragged half off the page shows only what the file keeps.
            <div className="absolute inset-0 overflow-hidden">
              <OverlayLayer
                onBackgroundClick={() => setBoxSelected(false)}
                disabled={running}
                help="Arrow keys move the watermark, Shift with an arrow moves it further, Escape deselects it."
              >
                <OverlayBox
                  kind="watermark-box"
                  rect={handle}
                  resizable={false}
                  keepOnPage="centre"
                  label={`Watermark, page ${frame.pageIndex + 1}`}
                  selected={boxSelected}
                  disabled={running}
                  onSelect={() => setBoxSelected(true)}
                  onDeselect={() => setBoxSelected(false)}
                  onChange={onBoxChange}
                  hint="Drag to move"
                />
              </OverlayLayer>
            </div>
          )}
        </>
      );
    },
    [targetSet, layoutOptions, placement, drawable, type, text, font, fontSize, color, opacity, image, layer, running, boxSelected, onBoxChange],
  );

  let pageNote: string;
  if (!onThisPage) {
    pageNote =
      applyTo === 'range'
        ? `Page ${index + 1} is not watermarked — it is not in the pages you entered.`
        : `Page ${index + 1} is not watermarked — “${APPLY_LABEL[applyTo]}” leaves it out.`;
  } else if (layer === 'behind') {
    pageNote =
      'Behind content: in the file the page paints over the watermark, so it is hidden under anything opaque, such as a scanned page. Add it to see the real result.';
  } else if (type === 'image' && !image) {
    pageNote = `Page ${index + 1}: choose an image to see it here.`;
  } else {
    pageNote =
      placement === 'single'
        ? `Page ${index + 1}, as it will be watermarked. Drag the watermark to move it.`
        : `Page ${index + 1}, as it will be watermarked.`;
  }

  const previewBar = (
    <div className="flex h-14 items-center px-2 sm:h-12 sm:px-3">
      <p
        data-testid="watermark-page-note"
        data-watermarked={onThisPage ? 'true' : 'false'}
        aria-live="polite"
        className="line-clamp-2 min-w-0 text-xs text-[var(--color-text-secondary)]"
      >
        {pageNote}
      </p>
    </div>
  );

  const compareBar = (
    <div className="flex h-14 items-center gap-3 px-2 sm:h-12 sm:px-3" data-testid="compare-bar">
      <p data-testid="output-caption" className="min-w-0 truncate text-xs font-medium text-[var(--color-text-primary)] sm:text-sm">
        {compare === 'after' ? 'Watermarked — this is your file' : 'Before — your original'}
      </p>
      <div role="group" aria-label="Compare before and after" className="ml-auto flex shrink-0 rounded-lg border border-[var(--color-border)] p-0.5">
        {(['before', 'after'] as const).map((side) => (
          <button
            key={side}
            type="button"
            aria-pressed={compare === side}
            onClick={() => setCompare(side)}
            data-testid={`compare-${side}`}
            className={cn(
              'h-8 rounded-md px-3 text-xs font-medium',
              compare === side
                ? 'bg-[var(--color-primary)]/10 font-semibold text-[var(--color-primary)]'
                : 'text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]',
            )}
          >
            {side === 'before' ? 'Before' : 'After'}
          </button>
        ))}
      </div>
    </div>
  );

  const stage = (
    <PageViewer
      doc={viewerDoc}
      pageIndex={index}
      onPageChange={goToPage}
      overlay={done ? undefined : renderOverlay}
      footer={done ? compareBar : previewBar}
      pageLabel={showingOutput ? 'Watermarked page' : 'Page'}
    />
  );

  const rail = (
    <PageRail
      doc={viewerDoc}
      current={index}
      onSelect={goToPage}
      label={showingOutput ? 'Watermarked pages' : 'Pages'}
      renderBadge={(i) =>
        targetSet.has(i) ? null : (
          <span
            data-testid={`rail-badge-${i + 1}`}
            className="rounded-full bg-[var(--color-surface)] px-1.5 py-0.5 text-[9px] font-semibold leading-none text-[var(--color-text-secondary)] shadow-sm ring-1 ring-[var(--color-border)]"
          >
            Not watermarked
          </span>
        )
      }
    />
  );

  /* ── Controls ─────────────────────────────────────────────────────────── */

  const controls = (
    <div className="flex flex-col gap-5 p-3 sm:p-4" inert={run.phase === 'running'}>
      <div className="flex gap-1 rounded-lg bg-[var(--color-background)] p-1" role="group" aria-label="Watermark type">
        {(['text', 'image'] as WatermarkType[]).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => change(setType)(t)}
            aria-pressed={type === t}
            data-testid={`wm-type-${t}`}
            className={cn(
              'flex-1 rounded-lg py-2 text-sm font-medium transition-colors',
              type === t
                ? 'bg-white text-[var(--color-primary)] shadow-sm dark:bg-[var(--color-surface)]'
                : 'text-[var(--color-text-secondary)]',
            )}
          >
            {t === 'text' ? 'Text watermark' : 'Image watermark'}
          </button>
        ))}
      </div>

      {type === 'text' ? (
        <section className="flex flex-col gap-4" aria-label="Text">
          {preset && (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="wm-recipient" className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]">
                  {preset.recipientLabel}
                </label>
                <input
                  id="wm-recipient"
                  type="text"
                  value={recipient}
                  placeholder={preset.recipientPlaceholder}
                  onChange={(e) => editSentence(e.target.value, dateText)}
                  className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm outline-none focus:border-[var(--color-primary)]"
                />
              </div>
              <div>
                <label htmlFor="wm-date" className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]">
                  Date
                </label>
                <input
                  id="wm-date"
                  type="text"
                  value={dateText}
                  onChange={(e) => editSentence(recipient, e.target.value)}
                  className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm outline-none focus:border-[var(--color-primary)]"
                />
              </div>
            </div>
          )}
          <div>
            <label htmlFor="wm-text" className="mb-1 block text-sm font-medium text-[var(--color-text-primary)]">
              Watermark Text
            </label>
            <input
              id="wm-text"
              type="text"
              value={text}
              onChange={(e) => change(setText)(e.target.value)}
              className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm outline-none focus:border-[var(--color-primary)]"
            />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="wm-font" className="mb-1 block text-xs text-[var(--color-text-secondary)]">
                Font
              </label>
              <select
                id="wm-font"
                data-testid="wm-font"
                value={font}
                onChange={(e) => change(setFont)(e.target.value as WatermarkFont)}
                className="h-9 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-2 text-sm outline-none"
              >
                {WATERMARK_FONTS.map((f) => (
                  <option key={f.value} value={f.value}>
                    {f.label} Bold
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="wm-color" className="mb-1 block text-xs text-[var(--color-text-secondary)]">
                Color
              </label>
              <input
                id="wm-color"
                type="color"
                value={color}
                onChange={(e) => change(setColor)(e.target.value)}
                className="h-9 w-full cursor-pointer rounded-lg border border-[var(--color-border)]"
              />
            </div>
            <div className="col-span-2">
              <label htmlFor="wm-font-size" className={sliderLabel}>
                <span>Font Size</span>
                <span>{fontSize}pt</span>
              </label>
              <input
                id="wm-font-size"
                type="range"
                min={12}
                max={120}
                value={fontSize}
                onChange={(e) => change(setFontSize)(Number(e.target.value))}
                className="w-full accent-[var(--color-primary)]"
              />
            </div>
          </div>
        </section>
      ) : (
        <section className="flex flex-col gap-3" aria-labelledby="wm-image-heading">
          <h3 id="wm-image-heading" className={heading}>
            Image
          </h3>
          <input
            ref={imageInput}
            id="wm-image-input"
            data-testid="wm-image-input"
            type="file"
            accept={PDF_IMAGE_ACCEPT.join(',')}
            aria-label="Watermark image"
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => {
              void chooseImage(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <div className="flex items-center gap-3">
            {image && (
              <img
                src={image.url}
                alt=""
                className="size-12 shrink-0 rounded border border-[var(--color-border)] bg-[var(--color-background)] object-contain"
              />
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm text-[var(--color-text-primary)]" data-testid="wm-image-name">
                {image ? image.name : 'No image chosen'}
              </p>
              <p className="text-xs text-[var(--color-text-secondary)]">
                {imageReading
                  ? 'Reading the image…'
                  : image?.shrunk
                    ? `Reduced to ${image.width} × ${image.height} px, enough for a watermark.`
                    : image?.reencoded
                    ? `Converted to ${image.mime === 'image/png' ? 'PNG' : 'JPEG'} for the PDF.`
                    : 'JPEG, PNG, WebP, GIF, BMP, AVIF or HEIC. Transparency is kept.'}
              </p>
            </div>
            <button
              type="button"
              data-testid="wm-image-choose"
              onClick={() => imageInput.current?.click()}
              className="h-9 pointer-coarse:h-11 shrink-0 rounded-lg border border-[var(--color-border)] px-3 text-xs font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-background)]"
            >
              {image ? 'Change image' : 'Choose image'}
            </button>
          </div>
          {imageError && (
            <p role="alert" className="text-xs text-[var(--color-error)]">
              {imageError}
            </p>
          )}
          <div>
            <label htmlFor="wm-image-size" className={sliderLabel}>
              <span>Image width</span>
              <span>{imageScale}% of the page</span>
            </label>
            <input
              id="wm-image-size"
              data-testid="wm-image-size"
              type="range"
              min={10}
              max={100}
              value={imageScale}
              onChange={(e) => change(setImageScale)(Number(e.target.value))}
              className="w-full accent-[var(--color-primary)]"
            />
          </div>
        </section>
      )}

      <section className="grid grid-cols-2 gap-4" aria-label="Look">
        <div>
          <label htmlFor="wm-opacity" className={sliderLabel}>
            <span>Opacity</span>
            <span>{opacity}%</span>
          </label>
          <input
            id="wm-opacity"
            type="range"
            min={5}
            max={100}
            value={opacity}
            onChange={(e) => change(setOpacity)(Number(e.target.value))}
            className="w-full accent-[var(--color-primary)]"
          />
        </div>
        <div>
          <label htmlFor="wm-rotation" className={sliderLabel}>
            <span>Rotation</span>
            <span>{rotation}°</span>
          </label>
          <input
            id="wm-rotation"
            type="range"
            min={-90}
            max={90}
            value={rotation}
            onChange={(e) => change(setRotation)(Number(e.target.value))}
            className="w-full accent-[var(--color-primary)]"
          />
        </div>
      </section>

      <section className="flex flex-col gap-2" aria-labelledby="wm-placement-label">
        <h3 id="wm-placement-label" className={heading}>
          Placement
        </h3>
        <div className="flex gap-2" role="group" aria-labelledby="wm-placement-label">
          {(['single', 'tiled'] as const).map((p) => (
            <button
              key={p}
              type="button"
              onClick={() => change(setPlacement)(p)}
              aria-pressed={placement === p}
              data-testid={`wm-placement-${p}`}
              className={chip(placement === p)}
            >
              {p === 'single' ? 'Single' : 'Tiled'}
            </button>
          ))}
        </div>
        {placement === 'single' ? (
          <>
            <div className="flex items-start gap-4">
              <div className="grid shrink-0 grid-cols-3 gap-1" role="group" aria-label="Position">
                {WATERMARK_POSITIONS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => choosePreset(p)}
                    aria-pressed={position === p}
                    aria-label={POSITION_LABEL[p]}
                    title={POSITION_LABEL[p]}
                    data-testid={`wm-position-${p}`}
                    className={cn(
                      'flex size-8 items-center justify-center rounded-md border transition-colors',
                      position === p
                        ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/10'
                        : 'border-[var(--color-border)] hover:border-[var(--color-primary)]/50',
                    )}
                  >
                    <span
                      aria-hidden="true"
                      className={cn('size-2 rounded-full', position === p ? 'bg-[var(--color-primary)]' : 'bg-[var(--color-text-muted)]')}
                    />
                  </button>
                ))}
              </div>
              {position === 'custom' && (
                <div className="flex min-w-0 flex-1 flex-col items-start gap-2" data-testid="wm-position-custom">
                  <p className="text-xs text-[var(--color-text-secondary)]">
                    <span className="font-medium text-[var(--color-text-primary)]">Custom position.</span> The same spot on
                    every watermarked page. Pick one of the nine positions to snap back.
                  </p>
                  <button
                    type="button"
                    data-testid="wm-position-reset"
                    onClick={() => choosePreset('center')}
                    className="h-8 rounded-lg border border-[var(--color-border)] px-3 text-xs font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-background)]"
                  >
                    Reset position
                  </button>
                </div>
              )}
              {position !== 'center' && position !== 'custom' && (
                <div className="min-w-0 flex-1">
                  <label htmlFor="wm-margin" className={sliderLabel}>
                    <span>Distance from edge</span>
                    <span>{margin}pt</span>
                  </label>
                  <input
                    id="wm-margin"
                    data-testid="wm-margin"
                    type="range"
                    min={0}
                    max={144}
                    value={margin}
                    onChange={(e) => change(setMargin)(Number(e.target.value))}
                    className="w-full accent-[var(--color-primary)]"
                  />
                </div>
              )}
            </div>
            <div className="flex gap-2">
              <MmField
                label="Centre from left (mm)"
                testId="wm-centre-x"
                value={fieldCentre && geometry ? fieldCentre.x * geometry.widthPt * MM_PER_PT : null}
                onCommit={(x) => editMm({ x })}
              />
              <MmField
                label="Centre from top (mm)"
                testId="wm-centre-y"
                value={fieldCentre && geometry ? fieldCentre.y * geometry.heightPt * MM_PER_PT : null}
                onCommit={(y) => editMm({ y })}
              />
            </div>
            <p className="text-xs text-[var(--color-text-secondary)]">
              Drag the watermark on the page, use the arrow keys on it, or type where its centre goes on page {index + 1}.
            </p>
          </>
        ) : (
          <div>
            <p className="mb-2 text-xs text-[var(--color-text-secondary)]" data-testid="wm-tiled-note">
              Tiled copies cover the whole page, so there is no single watermark to drag.
            </p>
            <label htmlFor="wm-spacing" className={sliderLabel}>
              <span>Spacing</span>
              <span>{spacing}pt</span>
            </label>
            <input
              id="wm-spacing"
              data-testid="wm-spacing"
              type="range"
              min={0}
              max={200}
              value={spacing}
              onChange={(e) => change(setSpacing)(Number(e.target.value))}
              className="w-full accent-[var(--color-primary)]"
            />
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2" aria-labelledby="wm-apply-label">
        <h3 id="wm-apply-label" className={heading}>
          Apply to
        </h3>
        <div className="flex flex-wrap gap-2" role="group" aria-labelledby="wm-apply-label">
          {(['all', 'odd', 'even', 'range'] as WatermarkApplyTo[]).map((a) => (
            <button
              key={a}
              type="button"
              onClick={() => change(setApplyTo)(a)}
              data-testid={`wm-apply-${a}`}
              aria-pressed={applyTo === a}
              className={chip(applyTo === a)}
            >
              {APPLY_LABEL[a]}
            </button>
          ))}
        </div>
        {applyTo === 'range' && (
          <div>
            <label htmlFor="wm-page-range" className="mb-1 block text-xs text-[var(--color-text-secondary)]">
              Pages{pageCount > 0 ? ` (1-${pageCount})` : ''}
            </label>
            <input
              id="wm-page-range"
              data-testid="wm-page-range"
              type="text"
              value={pageRangeText}
              onChange={(e) => change(setPageRangeText)(e.target.value)}
              placeholder="1-5, 8, odd, last"
              aria-invalid={rangeError ? true : undefined}
              aria-describedby={rangeError ? 'wm-range-error wm-range-help' : 'wm-range-help'}
              autoComplete="off"
              spellCheck={false}
              className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-3 py-2 text-sm outline-none focus:border-[var(--color-primary)]"
            />
            {rangeError && (
              <p id="wm-range-error" data-testid="wm-range-error" className="mt-1 text-xs font-medium text-[var(--color-error)]">
                {rangeError}
              </p>
            )}
            <p id="wm-range-help" className="mt-1 text-xs text-[var(--color-text-secondary)]">
              Type pages: <code>1-5</code>, <code>8</code>, <code>odd</code>, <code>even</code>, <code>last</code>. Separate them with commas.
            </p>
          </div>
        )}
      </section>

      <section className="flex flex-col gap-2" aria-labelledby="wm-layer-label">
        <h3 id="wm-layer-label" className={heading}>
          Layer
        </h3>
        <div className="flex flex-wrap gap-2" role="group" aria-labelledby="wm-layer-label">
          {([['front', 'On top'], ['behind', 'Behind content']] as const).map(([v, label]) => (
            <button
              key={v}
              type="button"
              onClick={() => change(setLayer)(v)}
              data-testid={`wm-layer-${v}`}
              aria-pressed={layer === v}
              className={chip(layer === v)}
            >
              {label}
            </button>
          ))}
        </div>
        {layer === 'behind' && (
          <p className="text-xs leading-snug text-[var(--color-text-secondary)]">
            Hidden on pages with an opaque background, such as scans.
          </p>
        )}
      </section>

      <p className="sr-only" role="status" aria-live="polite" data-testid="wm-position-announce">
        {positionNote}
      </p>
    </div>
  );

  const result = done && run.result ? (
    <div className="flex flex-col gap-4 p-3 sm:p-4" data-testid="watermark-result">
      <section className="flex flex-col gap-1.5" aria-labelledby="wm-result-heading">
        <h3 id="wm-result-heading" className={heading}>
          Watermark added
        </h3>
        <p className="text-sm text-[var(--color-text-secondary)]">
          {targets.length === pageCount
            ? `On all ${plural(pageCount, 'page')}.`
            : `On ${plural(targets.length, 'page')} of ${pageCount}: ${listPages(targets)}.`}
        </p>
        <p className="text-sm text-[var(--color-text-secondary)]">
          Look through any page with Before and After; press Make changes to adjust it.
        </p>
      </section>
      <NextStep href="/protect-pdf/" label="Protect PDF">
        Keep it private? Add a password with
      </NextStep>
    </div>
  ) : undefined;

  /* ── What the visitor is told ─────────────────────────────────────────── */

  const beside = wide ? 'on the right' : 'below';
  let prompt: string;
  let promptTone: 'info' | 'success' | 'error' = 'info';
  if (status !== 'ready') prompt = 'Opening your PDF…';
  else if (run.phase === 'running') prompt = 'Adding your watermark…';
  else if (run.phase === 'error') {
    prompt = 'The watermark could not be added. Try again.';
    promptTone = 'error';
  } else if (done) {
    prompt = 'Check any page, then download your watermarked PDF.';
    promptTone = 'success';
  } else if (phone && !optionsOpen) prompt = 'Open Options to set up your watermark, then press Add watermark.';
  else if (type === 'image' && !image) prompt = `Choose an image for your watermark ${beside}.`;
  else prompt = `Set up your watermark ${beside}, then press Add watermark.`;

  const hint =
    targets.length === pageCount
      ? `Adds the watermark to all ${plural(pageCount, 'page')}.`
      : `Adds the watermark to ${plural(targets.length, 'page')}: ${listPages(targets)}.`;

  const summary = run.result ? `${run.result.name} · ${formatBytes(run.result.size)} · ${plural(pageCount, 'page')}` : undefined;

  return (
    <ToolWorkspace
      toolId="watermark-pdf"
      active={active}
      empty={
        <DropZone
          accept={onPhoto ? ACCEPT_PDF_OR_PHOTO : ACCEPT}
          multiple={false}
          onFiles={acceptFile}
          hint={onPhoto ? 'A photo or a PDF to watermark' : 'PDF to watermark'}
        />
      }
      title="Watermark this PDF"
      prompt={prompt}
      promptTone={promptTone}
      optionsOpen={optionsOpen}
      onOptionsOpenChange={setOptionsOpen}
      fileBar={
        file ? (
          <WorkspaceFileBar
            file={file}
            extra={pageCount > 0 ? plural(pageCount, 'page') : undefined}
            onRemove={removeFile}
            onReplace={acceptFile}
            accept={ACCEPT}
            disabled={run.phase === 'running'}
          />
        ) : null
      }
      stage={stage}
      rail={rail}
      controls={controls}
      result={result}
      action={
        <ActionBar
          phase={run.phase}
          label="Add watermark"
          runningLabel="Adding watermark…"
          onRun={apply}
          disabledReason={disabledReason}
          hint={hint}
          progress={run.progress}
          progressLabel={run.progressLabel}
          onCancel={run.cancel}
          download={{ label: 'Download PDF', onDownload: download, ariaLabel: `Download PDF: ${outputName}` }}
          handoff={run.result ? { blob: run.result, name: run.result.name, pages: pageCount } : undefined}
          summary={summary}
          onEditAgain={run.invalidate}
          error={run.error}
        />
      }
    />
  );
}
