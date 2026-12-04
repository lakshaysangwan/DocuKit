import { useCallback, useEffect, useState } from 'react';
import ToolWorkspace from '@/components/islands/workspace/ToolWorkspace';
import ActionBar from '@/components/islands/workspace/ActionBar';
import WorkspaceFileBar from '@/components/islands/workspace/WorkspaceFileBar';
import ImageStage from '@/components/islands/workspace/ImageStage';
import { useToolRun } from '@/components/islands/workspace/use-tool-run';
import { loadImage, type LoadedImage } from '@/components/islands/workspace/load-image';
import { presetSentence, todayText, type WatermarkPreset } from './WatermarkPdfTool';
import { PDF_IMAGE_ACCEPT } from '@/lib/image-for-pdf';
import { watermarkPhoto, watermarkedPhotoName, type WatermarkedPhoto } from '@/lib/watermark-photo';
import { unsupportedChars } from '@/lib/watermark-fonts';
import { downloadBlob } from '@/lib/download';
import { formatBytes } from '@/lib/utils';

/**
 * The ID-copy task pages' photo path: the same sentence, tiling, opacity and
 * angle as the PDF watermark, drawn onto a phone photo of the ID. The result is
 * a fresh JPEG (PNG stays PNG) with no metadata. The photo is shown large, and
 * after a run as Before / After.
 */

const inputClass =
  'w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-4 py-2.5 text-sm outline-none focus:border-[var(--color-primary)]';
const labelClass = 'mb-1 block text-sm font-medium text-[var(--color-text-primary)]';

interface Output extends WatermarkedPhoto {
  name: string;
  url: string;
}

export interface IdPhotoWatermarkProps {
  file: File;
  preset: WatermarkPreset;
  /** Back to the empty state. */
  onRemove: () => void;
  /** A different photo. */
  onReplace: (photo: File) => void;
}

export default function IdPhotoWatermark({ file, preset, onRemove, onReplace }: IdPhotoWatermarkProps) {
  const [info, setInfo] = useState<(LoadedImage & { file: File }) | null>(null);
  const [failed, setFailed] = useState<File | null>(null);
  const [recipient, setRecipient] = useState('');
  const [dateText, setDateText] = useState('');
  const [text, setText] = useState(presetSentence(preset, '', ''));
  const [optionsOpen, setOptionsOpen] = useState(false);
  const run = useToolRun<Output>();
  const { invalidate } = run;

  // Today's date is read in the browser, so a page built days ago still shows today.
  useEffect(() => {
    const today = todayText();
    setDateText(today);
    setText(presetSentence(preset, '', today));
  }, [preset]);

  // The photo, read for display (EXIF orientation applied; a HEIC through its codec).
  useEffect(() => {
    let live = true;
    let made: LoadedImage | null = null;
    invalidate();
    setInfo(null);
    setFailed(null);
    loadImage(file).then(
      (loaded) => {
        if (live) {
          made = loaded;
          setInfo({ ...loaded, file });
        } else URL.revokeObjectURL(loaded.url);
      },
      () => {
        if (live) setFailed(file);
      },
    );
    return () => {
      live = false;
      if (made) URL.revokeObjectURL(made.url);
    };
  }, [file, invalidate]);

  const output = run.result;
  useEffect(() => () => {
    if (output) URL.revokeObjectURL(output.url);
  }, [output]);

  const editSentence = (nextRecipient: string, nextDate: string) => {
    setRecipient(nextRecipient);
    setDateText(nextDate);
    setText(presetSentence(preset, nextRecipient, nextDate));
    invalidate();
  };

  const badChars = unsupportedChars(text);
  const unreadable = failed === file;
  let disabledReason: string | null = null;
  if (unreadable) disabledReason = 'This file could not be read as a photo';
  else if (!info) disabledReason = 'Opening your photo…';
  else if (!text.trim()) disabledReason = 'Enter watermark text';
  else if (badChars.length > 0)
    disabledReason = `${badChars.slice(0, 3).join(' ')} cannot be written with the standard fonts. Use Latin letters, numbers and punctuation.`;

  const apply = useCallback(() => {
    if (disabledReason) return;
    const used = text;
    void run.start(async () => {
      // Let "Adding…" paint before the photo is decoded.
      await new Promise((resolve) => setTimeout(resolve, 0));
      const made = await watermarkPhoto(file, {
        text: used,
        fontSize: preset.fontSize,
        opacity: preset.opacity / 100,
        rotation: preset.rotation,
        spacing: preset.spacing,
      });
      return { ...made, name: watermarkedPhotoName(file.name, made.extension), url: URL.createObjectURL(made.blob) };
    });
  }, [disabledReason, text, file, preset, run]);

  const done = run.phase === 'done' && !!output;

  let prompt = 'Say who the copy is for, then press Add watermark.';
  let promptTone: 'info' | 'success' | 'error' = 'info';
  if (unreadable) {
    prompt = 'This file could not be read as a photo. Choose another.';
    promptTone = 'error';
  } else if (!info) prompt = 'Opening your photo…';
  else if (run.phase === 'running') prompt = 'Adding your watermark…';
  else if (run.phase === 'error') {
    prompt = 'The watermark could not be added. Try again.';
    promptTone = 'error';
  } else if (done) {
    prompt = 'Check the photo, then download your watermarked copy.';
    promptTone = 'success';
  }

  const stage = (
    <ImageStage
      src={info?.url ?? null}
      alt={`Your photo: ${file.name}`}
      naturalWidth={info?.width ?? 0}
      naturalHeight={info?.height ?? 0}
      resultSrc={done ? output.url : null}
      resultAlt="Your photo with the watermark"
      beforeLabel="Your photo"
      afterLabel="Watermarked"
      busy={run.phase === 'running'}
      placeholder={unreadable ? 'This file could not be shown as a photo' : 'Reading the photo…'}
      footer={
        <p data-testid="stage-status" aria-live="polite" className="line-clamp-2 text-xs text-[var(--color-text-secondary)]">
          {done
            ? `${output.name} · ${output.width} × ${output.height} px · ${formatBytes(output.blob.size)} · saved as a new ${output.extension === 'png' ? 'PNG' : 'JPEG'} with no photo details`
            : info
              ? `Your photo · ${info.width} × ${info.height} px · ${formatBytes(file.size)}`
              : ''}
        </p>
      }
    />
  );

  const controls = (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-4">
        <div>
          <label htmlFor="wm-recipient" className={labelClass}>
            {preset.recipientLabel}
          </label>
          <input
            id="wm-recipient"
            type="text"
            value={recipient}
            placeholder={preset.recipientPlaceholder}
            onChange={(e) => editSentence(e.target.value, dateText)}
            className={inputClass}
          />
        </div>
        <div>
          <label htmlFor="wm-date" className={labelClass}>
            Date
          </label>
          <input id="wm-date" type="text" value={dateText} onChange={(e) => editSentence(recipient, e.target.value)} className={inputClass} />
        </div>
        <div>
          <label htmlFor="wm-text" className={labelClass}>
            Watermark Text
          </label>
          <input
            id="wm-text"
            type="text"
            value={text}
            onChange={(e) => {
              setText(e.target.value);
              invalidate();
            }}
            className={inputClass}
          />
        </div>
      </div>
      <p data-testid="photo-watermark-note" className="text-xs text-[var(--color-text-secondary)]">
        The text is repeated across the whole photo, see-through and turned, so it crosses every part of the ID. You get a
        new image file; your original photo is not changed.
      </p>
    </div>
  );

  return (
    <ToolWorkspace
      toolId="watermark-pdf"
      active
      empty={null}
      title="Watermark this photo"
      prompt={prompt}
      promptTone={promptTone}
      optionsOpen={optionsOpen}
      onOptionsOpenChange={setOptionsOpen}
      fileBar={
        <WorkspaceFileBar
          file={file}
          extra={info ? `${info.width} × ${info.height} px` : undefined}
          onRemove={onRemove}
          onReplace={(files) => files[0] && onReplace(files[0])}
          accept={PDF_IMAGE_ACCEPT}
          disabled={run.phase === 'running'}
        />
      }
      stage={stage}
      controls={controls}
      action={
        <ActionBar
          phase={run.phase}
          label="Add watermark"
          runningLabel="Adding watermark…"
          onRun={apply}
          disabledReason={disabledReason}
          hint="Saves a new image with the watermark across it. No location or camera details are carried over."
          onCancel={run.cancel}
          download={
            output
              ? {
                  label: 'Download image',
                  onDownload: () => downloadBlob(output.blob, output.name),
                  ariaLabel: `Download image: ${output.name}`,
                }
              : undefined
          }
          summary={output ? `${output.name} · ${formatBytes(output.blob.size)}` : undefined}
          onEditAgain={run.invalidate}
          error={run.error}
        />
      }
    />
  );
}
