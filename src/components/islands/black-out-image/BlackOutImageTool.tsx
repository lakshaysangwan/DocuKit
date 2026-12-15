import { useCallback, useEffect, useRef, useState } from 'react';
import { isCoarsePointer, isPhone, PHONE_QUERY } from '@/lib/viewport';
import { PenLine, Redo2, Trash2, Undo2 } from 'lucide-react';
import DropZone from '@/components/islands/shared/DropZone';
import NextStep from '@/components/islands/shared/NextStep';
import ToolWorkspace from '@/components/islands/workspace/ToolWorkspace';
import ActionBar from '@/components/islands/workspace/ActionBar';
import WorkspaceFileBar from '@/components/islands/workspace/WorkspaceFileBar';
import ImageStage from '@/components/islands/workspace/ImageStage';
import { OverlayBox, OverlayLayer, type OverlayChangePhase } from '@/components/islands/workspace/OverlayLayer';
import { useToolRun } from '@/components/islands/workspace/use-tool-run';
import { loadImage, type LoadedImage } from '@/components/islands/workspace/load-image';
import { useHistory } from '@/hooks/use-history';
import { useMediaQuery } from '@/hooks/use-media-query';
import { downloadBlob } from '@/lib/download';
import { formatName, sniffImageMime } from '@/lib/compress-image';
import { readPhotoMetadata } from '@/lib/strip-photo-metadata';
import {
  BLACK_OUT_INPUTS,
  BLACK_OUT_TYPES,
  COVER_MODE_LABEL,
  DEFAULT_COLOR,
  DEFAULT_STRENGTH,
  MAX_STRENGTH,
  REVERSIBLE_NOTE,
  blockSize,
  blurRadius,
  JPEG_SAVE_QUALITY,
  outputName,
  type CoverBox,
  type CoverMode,
  type CoveredImage,
} from '@/lib/black-out-image';
import type { RectNorm } from '@/lib/pdf/page-geometry';
import { formatBytes, generateId, cn } from '@/lib/utils';

/**
 * Black Out Part of a Photo, in the shared workspace.
 *
 * The photo is shown large; boxes are drawn on it (mouse, finger or pen, with
 * a "Draw boxes" switch so a finger can scroll instead), moved, resized and
 * removed, with undo. Each box is a solid fill (the default), pixelate or blur.
 * "Cover the boxes" decodes the photo, replaces the covered pixels
 * (src/lib/black-out-image.ts) and encodes the pixels as a new file, so there are
 * no layers and no metadata. Nothing is uploaded. One image at a time.
 */

const ACCEPTED = BLACK_OUT_TYPES;
const MIN_BOX = 0.01;
const SWATCHES = [
  { label: 'Black', value: '#000000' },
  { label: 'White', value: '#ffffff' },
];

interface Style {
  mode: CoverMode;
  color: string;
  strength: number;
}

interface Result extends CoveredImage {
  boxes: CoverBox[];
  /** Metadata items found in the new file when it was read back. */
  left: number;
  originalSize: number;
}

const MIME_OF = { jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' } as const;

const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`;

function formatNote(format: CoveredImage['format'], mime: string | null): string {
  if (mime === 'image/heic' || mime === 'image/heif' || mime === 'image/avif') return `Saved as a JPEG (quality ${JPEG_SAVE_QUALITY}).`;
  if (format === 'png') return 'Saved as a PNG, the same kind as your original.';
  if (format === 'webp') return 'Saved as a WebP (quality 95), the same kind as your original.';
  return `Saved as a JPEG (quality ${JPEG_SAVE_QUALITY}), the same kind as your original.`;
}

const toolbarButton =
  'inline-flex h-8 min-w-8 pointer-coarse:h-11 pointer-coarse:min-w-11 items-center justify-center gap-1 rounded-lg border border-[var(--color-border)] bg-[var(--color-surface)] px-2 text-xs font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-background)] disabled:cursor-not-allowed disabled:opacity-40';
const barButton =
  'inline-flex h-11 min-w-12 shrink-0 flex-col items-center justify-center gap-0.5 rounded-lg px-1.5 text-[10px] font-medium leading-none text-[var(--color-text-primary)] hover:bg-[var(--color-background)] disabled:cursor-not-allowed disabled:opacity-40 sm:h-9 sm:flex-row sm:gap-1.5 sm:border sm:border-[var(--color-border)] sm:px-2.5 sm:text-xs';
const chip =
  'inline-flex h-9 pointer-coarse:h-11 items-center justify-center rounded-lg border px-3 text-xs font-medium disabled:cursor-not-allowed disabled:opacity-40';

/** `initialMode` is the cover a task page starts on; the person can still change it. */
export default function BlackOutImageTool({ initialMode = 'solid' }: { initialMode?: CoverMode } = {}) {
  const [file, setFile] = useState<File | null>(null);
  const [info, setInfo] = useState<LoadedImage | null>(null);
  const [mime, setMime] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const history = useHistory<CoverBox[]>([]);
  const boxes = history.value;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [freshId, setFreshId] = useState<string | null>(null);
  // Drawing with a finger is an explicit choice: by default a swipe scrolls the page.
  const [drawMode, setDrawMode] = useState(() => !isCoarsePointer());
  const [style, setStyle] = useState<Style>({ mode: initialMode, color: DEFAULT_COLOR, strength: DEFAULT_STRENGTH });
  const [optionsOpen, setOptionsOpen] = useState(() => !isPhone());
  const [announcement, setAnnouncement] = useState('');
  const [resultUrl, setResultUrl] = useState<string | null>(null);
  const wide = useMediaQuery('(min-width: 1024px)');
  const phone = useMediaQuery(PHONE_QUERY);
  const coarse = useMediaQuery('(pointer: coarse)');
  const run = useToolRun<Result>();
  const { invalidate } = run;
  const { set: commit, preview, cancelPreview, undo, redo, reset, committed } = history;

  const active = !!file;
  const editing = run.phase === 'ready' || run.phase === 'error';
  const running = run.phase === 'running';
  const done = run.phase === 'done' && !!run.result;
  const selected = boxes.find((b) => b.id === selectedId) ?? null;

  /* ── The file ─────────────────────────────────────────────────────────── */

  const urlRef = useRef<string | null>(null);
  const revoke = useCallback(() => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current);
    urlRef.current = null;
  }, []);
  useEffect(() => revoke, [revoke]);

  const accept = useCallback(
    (files: File[]) => {
      const next = files[0];
      if (!next) return;
      revoke();
      reset([]);
      invalidate();
      setSelectedId(null);
      setFreshId(null);
      setInfo(null);
      setMime(null);
      setFailed(false);
      setOptionsOpen(!isPhone());
      setFile(next);
      next.slice(0, 64).arrayBuffer().then(
        (buf) => setMime(sniffImageMime(new Uint8Array(buf)) ?? ''),
        () => setFailed(true),
      );
      loadImage(next).then(
        (loaded) => {
          urlRef.current = loaded.url;
          setInfo(loaded);
        },
        () => setFailed(true),
      );
    },
    [revoke, reset, invalidate],
  );

  const removeFile = useCallback(() => {
    revoke();
    reset([]);
    invalidate();
    setSelectedId(null);
    setFile(null);
    setInfo(null);
    setMime(null);
    setFailed(false);
  }, [revoke, reset, invalidate]);

  // A change to the boxes makes a finished result stale.
  useEffect(() => {
    invalidate();
  }, [committed, invalidate]);

  // The result's own URL, for the comparison.
  useEffect(() => {
    if (!done || !run.result) {
      setResultUrl(null);
      return;
    }
    const url = URL.createObjectURL(run.result.blob);
    setResultUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [done, run.result]);

  /* ── Boxes ────────────────────────────────────────────────────────────── */

  const addBox = useCallback(
    (rect: RectNorm) => {
      const id = generateId();
      commit((current) => [...current, { id, rect, mode: style.mode, color: style.color, strength: style.strength }]);
      setSelectedId(id);
      setFreshId(id);
      setAnnouncement('Box added.');
    },
    [commit, style],
  );

  const addDefaultBox = useCallback(() => {
    const n = boxes.length % 5;
    addBox({ x: 0.3 + n * 0.03, y: 0.3 + n * 0.03, width: 0.3, height: 0.12 });
  }, [boxes.length, addBox]);

  const patchBox = useCallback(
    (id: string, patch: Partial<CoverBox>) => (current: CoverBox[]) => current.map((b) => (b.id === id ? { ...b, ...patch } : b)),
    [],
  );

  const onBoxChange = useCallback(
    (box: CoverBox, rect: RectNorm, phase: OverlayChangePhase, source: 'pointer' | 'keyboard') => {
      if (phase === 'cancel') cancelPreview();
      else if (phase === 'preview') preview(patchBox(box.id, { rect }));
      else {
        setFreshId(null);
        commit(patchBox(box.id, { rect }), source === 'keyboard' ? { coalesce: `keys:${box.id}` } : undefined);
      }
    },
    [cancelPreview, preview, commit, patchBox],
  );

  const removeBox = useCallback(
    (id: string) => {
      commit((current) => current.filter((b) => b.id !== id));
      setSelectedId((s) => (s === id ? null : s));
      setAnnouncement('Box removed.');
    },
    [commit],
  );

  /** Change how the selected box (or, with none selected, the next boxes) is covered. */
  const editStyle = useCallback(
    (patch: Partial<Style>) => {
      setStyle((s) => ({ ...s, ...patch }));
      if (selectedId) commit(patchBox(selectedId, patch), { coalesce: `style:${selectedId}` });
    },
    [selectedId, commit, patchBox],
  );

  const applyToAll = useCallback(() => {
    const s = selected ?? style;
    commit((current) => current.map((b) => ({ ...b, mode: s.mode, color: s.color, strength: s.strength })));
    setAnnouncement('Every box now uses this cover.');
  }, [selected, style, commit]);

  // Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z and Ctrl+Y, except while typing.
  useEffect(() => {
    if (!active || !editing) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
      const key = e.key.toLowerCase();
      if (key === 'z') {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      } else if (key === 'y') {
        e.preventDefault();
        redo();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [active, editing, undo, redo]);

  /* ── The run ──────────────────────────────────────────────────────────── */

  const loading = !!file && !failed && (!info || mime === null);
  const unusable = !!file && !failed && mime !== null && !(mime && BLACK_OUT_TYPES.includes(mime));
  const blocked = failed || unusable;

  const cover = useCallback(() => {
    if (!file || loading || blocked || boxes.length === 0) return;
    const list = boxes;
    const source = file;
    void run.start(async (work) => {
      // Let "Covering…" paint before the picture is decoded.
      await new Promise((resolve) => setTimeout(resolve, 0));
      const could = (why: string) => new Error(`${source.name} could not be covered${why ? `: ${why}` : '.'}`);
      // The picture is decoded, covered and saved in the image worker, so the page stays usable and shows real progress.
      const buffer = await source.arrayBuffer();
      const response = await work('image', { op: 'cover-image', buffer, boxes: list, progressPort: undefined as never }, [buffer]);
      if (!response) return null;
      if (response.status === 'error') throw could(response.message);
      const cover = response.status === 'success' ? response.stats?.cover : undefined;
      if (response.status !== 'success' || !cover) throw could('');
      const blob = new Blob([response.result], { type: MIME_OF[cover.format] });
      // Read the new file back with the same reader that lists a photo's details.
      const left = readPhotoMetadata(new Uint8Array(response.result), blob.type).items.length;
      return { name: outputName(source.name, cover.format), blob, ...cover, boxes: list, left, originalSize: source.size };
    });
  }, [file, loading, blocked, boxes, run]);

  /* ── Stage ────────────────────────────────────────────────────────────── */

  const typeName = mime ? formatName(mime) : null;
  const result = done ? run.result : null;
  const weak = boxes.some((b) => b.mode !== 'solid') || (!selected && style.mode !== 'solid' && boxes.length === 0);

  let stageStatus = '';
  if (file) {
    if (failed) stageStatus = `${file.name} could not be read as an image.`;
    else if (unusable) stageStatus = `${file.name} is not an image this tool takes (${BLACK_OUT_INPUTS}).`;
    else if (!info || mime === null) stageStatus = 'Reading the image…';
    else if (running) stageStatus = 'Covering…';
    else if (result) stageStatus = `${result.name}: ${result.width} × ${result.height} px · ${formatBytes(result.blob.size)}`;
    else stageStatus = `Your image (${typeName}, ${info.width} × ${info.height} px, ${formatBytes(file.size)}). ${plural(boxes.length, 'box', 'boxes')} drawn.`;
  }

  const swatchClass = (on: boolean) =>
    cn(chip, on ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/10 text-[var(--color-primary)]' : 'border-[var(--color-border)] text-[var(--color-text-primary)]');

  const boxVisual = (b: CoverBox) =>
    b.mode === 'solid' ? (
      <span aria-hidden="true" data-testid="cover-preview" data-mode="solid" className="pointer-events-none block size-full" style={{ background: b.color }} />
    ) : (
      <span
        aria-hidden="true"
        data-testid="cover-preview"
        data-mode={b.mode}
        className="pointer-events-none flex size-full items-center justify-center overflow-hidden bg-neutral-500/60 text-[10px] font-semibold text-white [background-image:repeating-linear-gradient(45deg,rgba(255,255,255,0.25)_0_4px,transparent_4px_8px)]"
      >
        {COVER_MODE_LABEL[b.mode]}
      </span>
    );

  const content =
    info && file ? (
      <div className="relative size-full">
        <img
          src={info.url}
          alt={`Your image: ${file.name}`}
          data-testid="compare-before"
          draggable={false}
          className="pointer-events-none absolute inset-0 block size-full object-contain"
        />
        <OverlayLayer
          onBackgroundClick={() => setSelectedId(null)}
          onDraw={drawMode && editing ? addBox : undefined}
          draftClassName="bg-black/40"
          disabled={!editing}
        >
          {boxes.map((b, i) => (
            <OverlayBox
              key={b.id}
              kind={b.mode}
              rect={b.rect}
              lockAspect={false}
              minWidth={MIN_BOX}
              label={`Box ${i + 1}, ${COVER_MODE_LABEL[b.mode]}`}
              selected={b.id === selectedId}
              disabled={!editing}
              onSelect={() => setSelectedId(b.id)}
              onDeselect={() => setSelectedId(null)}
              onRemove={() => removeBox(b.id)}
              onChange={(rect, phase, source) => onBoxChange(b, rect, phase, source)}
              hint={b.id === freshId ? 'Drag to move · corners to resize' : undefined}
            >
              {boxVisual(b)}
            </OverlayBox>
          ))}
        </OverlayLayer>
      </div>
    ) : undefined;

  const undoRedo = editing ? (
    <>
      <button type="button" onClick={undo} disabled={!history.canUndo} aria-label="Undo" title="Undo (Ctrl+Z)" data-testid="undo" className={toolbarButton}>
        <Undo2 className="size-4" aria-hidden="true" />
        <span className="max-md:hidden">Undo</span>
      </button>
      <button type="button" onClick={redo} disabled={!history.canRedo} aria-label="Redo" title="Redo (Ctrl+Shift+Z)" data-testid="redo" className={toolbarButton}>
        <Redo2 className="size-4" aria-hidden="true" />
        <span className="max-md:hidden">Redo</span>
      </button>
    </>
  ) : undefined;

  const press = coarse ? 'tap' : 'click';
  const footer = (
    <div className="flex flex-col gap-1">
      {editing && info && (
        <div className="flex min-h-11 items-center gap-1 sm:gap-2" data-testid="selection-bar">
          <button
            type="button"
            onClick={() => setDrawMode((on) => !on)}
            aria-pressed={drawMode}
            data-testid="draw-toggle"
            title="When on, a drag on the image draws a box. Turn it off to scroll a zoomed image with a finger."
            className={cn(
              barButton,
              drawMode && 'bg-[var(--color-primary)]/10 text-[var(--color-primary)] sm:border-[var(--color-primary)]',
            )}
          >
            <PenLine className="size-4" aria-hidden="true" />
            Draw boxes
          </button>
          {selected ? (
            <button type="button" onClick={() => removeBox(selected.id)} data-testid="overlay-remove" className={cn(barButton, 'ml-auto text-[var(--color-error)]')}>
              <Trash2 className="size-4" aria-hidden="true" />
              Remove box
            </button>
          ) : (
            <button type="button" onClick={addDefaultBox} data-testid="add-box" className={cn(barButton, 'ml-auto')}>
              Add box
            </button>
          )}
        </div>
      )}
      <p data-testid="stage-status" aria-live="polite" className="line-clamp-2 text-xs text-[var(--color-text-secondary)]">
        {stageStatus}
      </p>
    </div>
  );

  const stage = file ? (
    <ImageStage
      src={info?.url ?? null}
      alt={`Your image: ${file.name}`}
      naturalWidth={info?.width ?? 0}
      naturalHeight={info?.height ?? 0}
      resultSrc={resultUrl}
      resultAlt="The covered image"
      beforeLabel="Your image"
      afterLabel="Covered copy"
      busy={running}
      placeholder={failed ? 'This file could not be shown as an image' : 'Reading the image…'}
      content={content}
      toolbarStart={undoRedo}
      footer={footer}
    />
  ) : null;

  /* ── Controls ─────────────────────────────────────────────────────────── */

  const heading = 'text-sm font-semibold text-[var(--color-text-primary)]';
  const note = 'text-xs leading-5 text-[var(--color-text-secondary)]';
  const shown: Style = selected ?? style;
  const w = info?.width ?? 0;
  const h = info?.height ?? 0;
  const strengthText =
    shown.mode === 'pixelate'
      ? `Blocks of ${blockSize(shown.strength, w, h)} px`
      : `Blur of ${blurRadius(shown.strength, w, h)} px`;
  const showNote = shown.mode !== 'solid' || boxes.some((b) => b.mode !== 'solid');

  const controls = (
    <div className="flex flex-col gap-5 p-3 sm:p-4" inert={running}>
      <span role="status" aria-live="polite" className="sr-only" data-testid="announcement">
        {announcement}
      </span>
      <section className="flex flex-col gap-2" aria-labelledby="boi-cover-heading">
        <h3 id="boi-cover-heading" className={heading} data-testid="cover-heading">
          {selected ? 'Cover for the selected box' : 'Cover for new boxes'}
        </h3>
        <div role="group" aria-label="How to cover" className="flex flex-wrap gap-2">
          {(['solid', 'pixelate', 'blur'] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={shown.mode === m}
              onClick={() => editStyle({ mode: m })}
              data-testid={`mode-${m}`}
              className={swatchClass(shown.mode === m)}
            >
              {COVER_MODE_LABEL[m]}
              {m === 'solid' ? ' (best)' : ''}
            </button>
          ))}
        </div>
        {shown.mode === 'solid' ? (
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Fill colour">
            {SWATCHES.map((s) => (
              <button
                key={s.value}
                type="button"
                aria-pressed={shown.color.toLowerCase() === s.value}
                onClick={() => editStyle({ color: s.value })}
                data-testid={`color-${s.label.toLowerCase()}`}
                className={swatchClass(shown.color.toLowerCase() === s.value)}
              >
                <span aria-hidden="true" className="mr-1.5 inline-block size-3.5 rounded-sm border border-neutral-400" style={{ background: s.value }} />
                {s.label}
              </button>
            ))}
            <label className="flex items-center gap-2 text-xs text-[var(--color-text-secondary)]">
              Other colour
              <input
                type="color"
                value={shown.color}
                onChange={(e) => editStyle({ color: e.target.value })}
                data-testid="cover-color"
                className="h-9 w-12 cursor-pointer rounded border border-[var(--color-border)] bg-transparent p-0.5"
              />
            </label>
          </div>
        ) : (
          <label className="flex flex-col gap-1 text-xs text-[var(--color-text-secondary)]">
            <span data-testid="strength-text">
              {shown.mode === 'pixelate' ? 'Block size' : 'Blur strength'}: {strengthText}
            </span>
            <input
              type="range"
              min={1}
              max={MAX_STRENGTH}
              step={1}
              value={shown.strength}
              onChange={(e) => editStyle({ strength: Number(e.target.value) })}
              data-testid="cover-strength"
              aria-label={shown.mode === 'pixelate' ? 'Block size' : 'Blur strength'}
            />
          </label>
        )}
        {showNote && (
          <p
            role="note"
            data-testid="reversible-note"
            className="rounded-lg border border-[var(--color-error)]/40 bg-[var(--color-error)]/5 p-2 text-xs leading-5 text-[var(--color-text-primary)]"
          >
            {REVERSIBLE_NOTE}
          </p>
        )}
        <button
          type="button"
          onClick={applyToAll}
          disabled={boxes.length === 0}
          data-testid="apply-all"
          className="inline-flex h-9 pointer-coarse:h-11 items-center justify-center rounded-lg border border-[var(--color-border)] px-3 text-xs font-medium text-[var(--color-text-primary)] hover:bg-[var(--color-background)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          Use this cover for all boxes
        </button>
      </section>

      <section className="flex flex-col gap-1.5" aria-labelledby="boi-how-heading">
        <h3 id="boi-how-heading" className={heading}>
          Boxes ({boxes.length})
        </h3>
        <p className={note}>
          Drag across the image to draw a box. Drag a box to move it and pull a corner to resize it. With a box
          focused, the arrow keys move it, plus and minus resize it, and Delete removes it.
        </p>
      </section>

      <section className="flex flex-col gap-1.5">
        <p className={note}>
          The covered pixels are replaced in the copy you download; your original file is not changed. Copies of the
          image you already sent or posted still show what was under the boxes. The copy is saved as a new image with
          no location, date or camera details. One image at a time. Nothing is uploaded: the image is read and rewritten
          in this browser.
        </p>
      </section>
    </div>
  );

  /* ── Result ───────────────────────────────────────────────────────────── */

  const counts = result
    ? (['solid', 'pixelate', 'blur'] as const).map((m) => [m, result.boxes.filter((b) => b.mode === m).length] as const).filter(([, n]) => n > 0)
    : [];
  const resultPanel = result ? (
    <div className="flex flex-col gap-3 p-3 sm:p-4" data-testid="result-panel">
      <h3 className={heading} data-testid="facts-heading">
        {result.name}
      </h3>
      <p className="text-sm text-[var(--color-text-primary)]" data-testid="covered-summary">
        {plural(result.applied, 'area')} covered:{' '}
        {counts.map(([m, n]) => `${n} ${COVER_MODE_LABEL[m].toLowerCase()}`).join(', ')}.
      </p>
      <p className={cn('text-sm font-medium', result.left === 0 ? 'text-[var(--color-success)]' : 'text-[var(--color-error)]')} data-testid="verify" data-left={result.left}>
        {result.left === 0
          ? 'Checked: the new file was read again and no location, date, camera or other details are in it.'
          : `Checked: the new file was read again and ${plural(result.left, 'detail')} remain.`}
      </p>
      <p className={note} data-testid="format-note">
        {formatNote(result.format, mime)} {formatBytes(result.originalSize)} → {formatBytes(result.blob.size)}
      </p>
      {result.boxes.some((b) => b.mode === 'solid') && (
        <p className={note}>Solid fills replaced the covered pixels in this copy: what was under them is not in the file.</p>
      )}
      {result.boxes.some((b) => b.mode !== 'solid') && <p className={note}>{REVERSIBLE_NOTE}</p>}
      <NextStep href="/redact-pdf/" label="Redact PDF">
        Need to black out text in a PDF?
      </NextStep>
    </div>
  ) : undefined;

  /* ── What the visitor is told ─────────────────────────────────────────── */

  const closed = phone && !optionsOpen;
  const beside = wide ? 'on the right' : 'below';
  let prompt: string;
  let promptTone: 'info' | 'success' | 'error' = 'info';
  if (loading) prompt = 'Reading your image…';
  else if (blocked) {
    prompt = `${file?.name ?? 'This file'} cannot be covered: choose a ${BLACK_OUT_INPUTS} image.`;
    promptTone = 'error';
  } else if (running) prompt = 'Covering your image…';
  else if (run.phase === 'error') {
    prompt = 'The image could not be covered. Try again.';
    promptTone = 'error';
  } else if (done) {
    prompt = 'Compare your image with the covered copy, then download it.';
    promptTone = 'success';
  } else if (boxes.length === 0) {
    if (!drawMode) prompt = coarse ? 'Tap Draw boxes, then drag a finger over what to cover. Or press Add box.' : 'Turn on Draw boxes to drag over what to cover, or press Add box.';
    else if (coarse) prompt = 'Drag a finger over what you want to cover. Turn off Draw boxes to scroll the page again.';
    else prompt = 'Drag across what you want to cover.';
  } else if (selected) prompt = 'Drag the box to move it, pull a corner to resize it, or draw another.';
  else if (closed) prompt = 'Open Options to choose how each box covers, then press Cover the boxes.';
  else prompt = `Choose how to cover ${beside} (solid fill is the safest), then press Cover the boxes, or ${press} a box to change it.`;

  const disabledReason = loading
    ? 'Reading the image…'
    : blocked
      ? 'This is not an image this tool takes'
      : boxes.length === 0
        ? 'Draw at least one box first'
        : null;

  return (
    <ToolWorkspace
      toolId="black-out-image"
      active={active}
      empty={<DropZone accept={ACCEPTED} multiple={false} onFiles={accept} hint={`${BLACK_OUT_INPUTS} · one image at a time`} />}
      title="Cover part of this image"
      prompt={prompt}
      promptTone={promptTone}
      optionsOpen={optionsOpen}
      onOptionsOpenChange={setOptionsOpen}
      fileBar={
        file ? (
          <WorkspaceFileBar
            file={file}
            extra={info ? `${typeName ? `${typeName} · ` : ''}${info.width} × ${info.height} px` : undefined}
            onRemove={removeFile}
            onReplace={accept}
            accept={ACCEPTED}
            disabled={running}
          />
        ) : null
      }
      stage={stage}
      controls={controls}
      result={resultPanel}
      action={
        <ActionBar
          phase={run.phase}
          label="Cover the boxes"
          runningLabel="Covering…"
          onRun={cover}
          disabledReason={disabledReason}
          hint={`${plural(boxes.length, 'box', 'boxes')} will be covered in a new copy (name-covered); your original is not changed.${weak ? ' Pixelate and blur can sometimes be undone.' : ''}`}
          progress={run.progress}
          progressLabel={run.progressLabel}
          onCancel={run.cancel}
          download={
            result
              ? { label: 'Download', onDownload: () => downloadBlob(result.blob, result.name), ariaLabel: `Download ${result.name}` }
              : { label: 'Download', onDownload: () => {} }
          }
          handoff={
            result
              ? {
                  blob: result.blob,
                  name: result.name,
                  warning: result.boxes.some((b) => b.mode !== 'solid') ? REVERSIBLE_NOTE : undefined,
                }
              : undefined
          }
          summary={result ? `${result.name} · ${formatBytes(result.blob.size)}` : undefined}
          onEditAgain={invalidate}
          error={run.error}
        />
      }
    />
  );
}
