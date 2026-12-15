import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import DropZone from '@/components/islands/shared/DropZone';
import NextStep from '@/components/islands/shared/NextStep';
import ToolWorkspace from '@/components/islands/workspace/ToolWorkspace';
import ActionBar from '@/components/islands/workspace/ActionBar';
import WorkspaceFileBar from '@/components/islands/workspace/WorkspaceFileBar';
import ImageStage from '@/components/islands/workspace/ImageStage';
import { useToolRun } from '@/components/islands/workspace/use-tool-run';
import { loadImage, type LoadedImage } from '@/components/islands/workspace/load-image';
import { suffixedName } from '@/lib/output-name';
import { CHECKERBOARD, useInkExtraction } from '@/components/islands/signature-photo/use-ink-extraction';
import { DARK_PHOTO_BELOW } from '@/lib/sign/signature-extract';
import { InkExtractor, readSignaturePhoto, type SignaturePhoto } from '@/components/islands/sign-pdf/signature-image';
import { useMediaQuery } from '@/hooks/use-media-query';
import { PHONE_QUERY } from '@/lib/viewport';
import { downloadBlob } from '@/lib/download';
import { canvasToBlob } from '@/lib/canvas-2d';
import { PDF_IMAGE_ACCEPT } from '@/lib/image-for-pdf';
import { formatBytes, cn } from '@/lib/utils';

/**
 * Signature to Transparent PNG, in the shared workspace.
 *
 * The same extraction as Sign PDF's Upload tab (src/lib/sign/signature-extract.ts,
 * run in a worker through `InkExtractor`): the paper becomes transparent, the
 * picture is cropped to the ink, Sensitivity and "Make ink black" move live.
 * The action encodes what is shown as a new PNG (name-signature.png), which
 * carries no metadata. Nothing is uploaded.
 */

const HINT_TYPES = 'JPEG, PNG, WebP, HEIC, GIF, BMP or AVIF';

interface Result {
  blob: Blob;
  url: string;
  name: string;
  width: number;
  height: number;
}

const outputName = (fileName: string) => suffixedName(fileName, 'signature', 'png', 'signature');

export default function SignaturePngTool() {
  const [file, setFile] = useState<File | null>(null);
  const [info, setInfo] = useState<LoadedImage | null>(null);
  const [photo, setPhoto] = useState<SignaturePhoto | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [sensitivity, setSensitivity] = useState(50);
  const [black, setBlack] = useState(false);
  const [paperBrightness, setPaperBrightness] = useState(255);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const wide = useMediaQuery('(min-width: 1024px)');
  const phone = useMediaQuery(PHONE_QUERY);
  const run = useToolRun<Result>();
  const { invalidate } = run;
  const extractor = useRef<InkExtractor | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const sliderHint = useId();
  const infoUrl = useRef<string | null>(null);
  const resultUrl = useRef<string | null>(null);

  const { ink, inkFor, working, setInk, setWorking } = useInkExtraction(extractor, photo, true, { sensitivity, black });

  useEffect(
    () => () => {
      extractor.current?.dispose();
      if (infoUrl.current) URL.revokeObjectURL(infoUrl.current);
      if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
    },
    [],
  );

  const forgetResultUrl = () => {
    if (resultUrl.current) URL.revokeObjectURL(resultUrl.current);
    resultUrl.current = null;
  };

  const choose = useCallback(
    async (files: File[]) => {
      const next = files[0];
      if (!next) return;
      invalidate();
      forgetResultUrl();
      if (infoUrl.current) URL.revokeObjectURL(infoUrl.current);
      infoUrl.current = null;
      setProblem(null);
      setFile(next);
      setInfo(null);
      setPhoto(null);
      setInk(null);
      setSensitivity(50);
      setBlack(false);
      try {
        const [shown, read] = await Promise.all([loadImage(next), readSignaturePhoto(next)]);
        infoUrl.current = shown.url;
        extractor.current ??= new InkExtractor();
        const brightness = await extractor.current.prepare(read.pixels);
        setPaperBrightness(brightness);
        setWorking(true);
        setInfo(shown);
        setPhoto(read);
      } catch {
        setProblem(`${next.name} could not be read as a picture. Try a ${HINT_TYPES} file.`);
      }
    },
    [invalidate, setInk, setWorking],
  );

  const clear = useCallback(() => {
    invalidate();
    forgetResultUrl();
    if (infoUrl.current) URL.revokeObjectURL(infoUrl.current);
    infoUrl.current = null;
    setFile(null);
    setInfo(null);
    setPhoto(null);
    setInk(null);
    setProblem(null);
  }, [invalidate, setInk]);

  // Draw the cleaned signature in the preview, in the same commit as data-ink-for.
  useLayoutEffect(() => {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    if (!ink) {
      canvas.width = canvas.height = 1;
      return;
    }
    canvas.width = ink.width;
    canvas.height = ink.height;
    ctx.putImageData(new ImageData(new Uint8ClampedArray(ink.data), ink.width, ink.height), 0, 0);
  }, [ink, photo]);

  // A setting moved: the saved PNG is no longer what is shown.
  const settingsKey = `${sensitivity}-${black}`;
  const seen = useRef(settingsKey);
  useEffect(() => {
    if (seen.current === settingsKey) return;
    seen.current = settingsKey;
    invalidate();
  }, [settingsKey, invalidate]);

  const active = !!file;
  const ready = !!photo && !working;
  const noInk = ready && !ink;
  const done = run.phase === 'done' && !!run.result;
  const result = run.result;

  const make = useCallback(() => {
    if (!ink || !file) return;
    void run.start(async () => {
      // A fresh encode of the pixels: no metadata from the photo can be in it.
      const canvas = document.createElement('canvas');
      canvas.width = ink.width;
      canvas.height = ink.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('No canvas.');
      ctx.putImageData(new ImageData(new Uint8ClampedArray(ink.data), ink.width, ink.height), 0, 0);
      const blob = await canvasToBlob(canvas, 'image/png');
      forgetResultUrl();
      const url = URL.createObjectURL(blob);
      resultUrl.current = url;
      return { blob, url, name: outputName(file.name), width: ink.width, height: ink.height };
    });
  }, [ink, file, run]);

  /* ── Stage ────────────────────────────────────────────────────────────── */

  const stage = file ? (
    <ImageStage
      src={info?.url ?? null}
      alt={`Your picture: ${file.name}`}
      naturalWidth={info?.width ?? 0}
      naturalHeight={info?.height ?? 0}
      resultSrc={done ? result!.url : null}
      resultAlt="Your signature as a transparent PNG"
      beforeLabel="Your picture"
      afterLabel="Transparent PNG"
      placeholder={problem ? 'This file could not be shown as a picture' : 'Reading the picture…'}
      footer={
        <p data-testid="stage-status" aria-live="polite" className="line-clamp-2 text-xs text-[var(--color-text-secondary)]">
          {problem
            ? problem
            : !photo
              ? 'Reading the picture…'
              : done
                ? `${result!.name}: ${result!.width} × ${result!.height} px · ${formatBytes(result!.blob.size)}`
                : `Your picture (${info?.width} × ${info?.height} px, ${formatBytes(file.size)}). The signature is picked out on the right.`}
        </p>
      }
    />
  ) : null;

  /* ── Controls ─────────────────────────────────────────────────────────── */

  const heading = 'text-sm font-semibold text-[var(--color-text-primary)]';
  const note = 'text-xs leading-5 text-[var(--color-text-secondary)]';

  const controls = (
    <div className="flex flex-col gap-5 p-3 sm:p-4" inert={run.phase === 'running'}>
      <section className="flex flex-col gap-2" aria-labelledby="sigpng-preview-heading">
        <h3 id="sigpng-preview-heading" className={heading}>
          Your signature without the paper
        </h3>
        <div
          className="relative flex h-32 items-center justify-center overflow-hidden rounded-lg border border-[var(--color-border)] p-2 md:h-40"
          style={CHECKERBOARD}
          data-testid="signature-preview"
          data-state={!photo || working ? 'working' : noInk ? 'empty' : 'ready'}
          data-ink-for={inkFor}
        >
          <canvas
            ref={canvasRef}
            role="img"
            aria-label="Your signature with the paper taken out"
            data-testid="signature-preview-canvas"
            className={cn('max-h-full max-w-full', (noInk || !photo) && 'hidden')}
          />
          {noInk && <p className="text-xs text-neutral-700">No ink found at this sensitivity.</p>}
          {(!photo || working) && !problem && <p className="text-xs text-neutral-700">Taking out the paper…</p>}
        </div>
        {noInk && (
          <p role="status" className="text-xs font-medium text-[var(--color-error)]" data-testid="no-ink">
            {paperBrightness < DARK_PHOTO_BELOW
              ? 'This photo is too dark: there is no light paper to tell the ink from. Take it again in brighter light, or sign on white paper.'
              : 'No signature found. Move Sensitivity to the right, or try a clearer photo of dark ink on light paper.'}
          </p>
        )}
      </section>

      <section className="flex flex-col gap-3" aria-labelledby="sigpng-options-heading">
        <h3 id="sigpng-options-heading" className={heading}>
          Adjust
        </h3>
        <div className="flex flex-col gap-1">
          <label className="flex items-center gap-3 text-sm text-[var(--color-text-primary)]">
            <span className="w-20 shrink-0">Sensitivity</span>
            <input
              type="range"
              min={0}
              max={100}
              step={1}
              value={sensitivity}
              onChange={(e) => setSensitivity(Number(e.target.value))}
              aria-describedby={sliderHint}
              data-testid="signature-sensitivity"
              className="h-6 min-w-0 flex-1 accent-[var(--color-primary)]"
            />
          </label>
          <p id={sliderHint} className={note}>
            Shadows, lines or print behind the signature can leave marks: move left to drop them, right to keep faint ink.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm text-[var(--color-text-primary)]">
          <input
            type="checkbox"
            checked={black}
            onChange={(e) => setBlack(e.target.checked)}
            data-testid="signature-ink-black"
            className="size-4 accent-[var(--color-primary)]"
          />
          Make ink black
        </label>
      </section>

      <p className={note} data-testid="honest-note">
        This works best on a clear photo of dark ink on plain, light paper, in even light. Lined or printed paper, shadows,
        creases and pale pencil can leave marks or lose strokes; check the picture before you use it.
      </p>

      <DropZone accept={PDF_IMAGE_ACCEPT} multiple={false} onFiles={choose} compact compactLabel="Choose another picture" hint={HINT_TYPES} />

      <p className={note}>
        The PNG is a new file with only the signature in it; nothing from your photo, such as its location or date, is
        kept. Nothing is uploaded: the paper is taken out in this browser.
      </p>
    </div>
  );

  const resultPanel = done ? (
    <div className="flex flex-col gap-4 p-3 sm:p-4" data-testid="result-panel">
      <section aria-labelledby="sigpng-result-heading" className="flex flex-col gap-2">
        <h3 id="sigpng-result-heading" className={heading} data-testid="facts-heading">
          {result!.name}
        </h3>
        <p className={note} data-testid="result-facts">
          A transparent PNG, {result!.width} × {result!.height} px, cropped to the ink. Paste it into a document, or add it to a
          PDF with Sign PDF.
        </p>
      </section>
      <NextStep href="/sign-pdf/" label="Sign PDF">
        Want to put it on a PDF?
      </NextStep>
    </div>
  ) : undefined;

  /* ── What the visitor is told ─────────────────────────────────────────── */

  const beside = wide ? 'on the right' : 'below';
  let prompt: string;
  let promptTone: 'info' | 'success' | 'error' = 'info';
  if (problem) {
    prompt = problem;
    promptTone = 'error';
  } else if (!photo || working) prompt = 'Taking the paper out…';
  else if (noInk) {
    prompt = 'No signature was found. Move Sensitivity to the right, or try a clearer photo.';
    promptTone = 'error';
  } else if (run.phase === 'error') {
    prompt = 'The PNG could not be made. Try again.';
    promptTone = 'error';
  } else if (done) {
    prompt = 'Download your signature as a transparent PNG.';
    promptTone = 'success';
  } else if (phone && !optionsOpen) prompt = 'Open Options to check the signature, then press Make transparent PNG.';
  else prompt = `Check the signature ${beside}, adjust Sensitivity if needed, then press Make transparent PNG.`;

  const disabledReason = problem
    ? 'This picture could not be read'
    : !photo || working
      ? 'Taking out the paper…'
      : noInk
        ? 'No signature found: move Sensitivity to the right'
        : null;

  return (
    <ToolWorkspace
      toolId="signature-to-transparent-png"
      active={active}
      empty={<DropZone accept={PDF_IMAGE_ACCEPT} multiple={false} onFiles={choose} prompt="Drop a photo of your signature" hint={`${HINT_TYPES}. Dark ink on light paper works best.`} />}
      title="Make a transparent signature"
      prompt={prompt}
      promptTone={promptTone}
      optionsOpen={optionsOpen}
      onOptionsOpenChange={setOptionsOpen}
      fileBar={
        file ? (
          <WorkspaceFileBar
            file={file}
            extra={info ? `${info.width} × ${info.height} px` : undefined}
            onRemove={clear}
            onReplace={choose}
            accept={PDF_IMAGE_ACCEPT}
            disabled={run.phase === 'running'}
          />
        ) : null
      }
      stage={stage}
      controls={controls}
      result={resultPanel}
      action={
        <ActionBar
          phase={run.phase}
          label="Make transparent PNG"
          runningLabel="Saving…"
          onRun={make}
          disabledReason={disabledReason}
          hint="Saves the signature as a PNG with a transparent background (name-signature.png), cropped to the ink."
          progress={50}
          progressLabel={run.progressLabel}
          onCancel={run.cancel}
          download={
            result
              ? { label: 'Download PNG', onDownload: () => downloadBlob(result.blob, result.name), ariaLabel: `Download ${result.name}` }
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
