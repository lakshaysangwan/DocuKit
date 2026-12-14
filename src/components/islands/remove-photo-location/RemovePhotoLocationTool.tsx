import { useCallback, useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import DropZone from '@/components/islands/shared/DropZone';
import MultiFileDownload, { useMultiFileDownload, type MultiFile } from '@/components/islands/shared/MultiFileDownload';
import NextStep from '@/components/islands/shared/NextStep';
import ToolWorkspace from '@/components/islands/workspace/ToolWorkspace';
import ActionBar from '@/components/islands/workspace/ActionBar';
import WorkspaceFileBar from '@/components/islands/workspace/WorkspaceFileBar';
import ImageStage from '@/components/islands/workspace/ImageStage';
import { useToolRun } from '@/components/islands/workspace/use-tool-run';
import { loadImage, type LoadedImage } from '@/components/islands/workspace/load-image';
import { useMediaQuery } from '@/hooks/use-media-query';
import { PHONE_QUERY } from '@/lib/viewport';
import { downloadBlob } from '@/lib/download';
import { formatName, uniqueNames } from '@/lib/compress-image';
import { CLEAN_INPUTS, CLEAN_TYPES, HEIC_JPEG_QUALITY, cleanPhoto, inspectPhoto, type CleanedPhoto } from '@/lib/clean-photo';
import { ORIENTATION_TEXT, type MetaItem } from '@/lib/photo-exif';
import type { PhotoReport } from '@/lib/strip-photo-metadata';
import { formatBytes, generateId, cn } from '@/lib/utils';

/**
 * Remove Photo Location, in the shared workspace.
 *
 * Photos are read as soon as they are added, and what each one holds (where it
 * was taken, when, with what) is listed in plain words. "Remove location and
 * details" then makes a clean copy of each (src/lib/strip-photo-metadata.ts:
 * JPEG, PNG and WebP are rewritten without re-saving the picture; HEIC is saved
 * as a JPEG) and reads the new file again to say what, if anything, is left.
 * Nothing is uploaded.
 */

const ACCEPTED = CLEAN_TYPES.concat('image/heif');
const NO_FILES: MultiFile[] = [];

interface Item {
  id: string;
  file: File;
  info: LoadedImage | null;
  /** The real format, from the file's bytes; null when it is not one this tool takes. */
  mime: string | null;
  report: PhotoReport | null;
  /** The file could not be read as a photo. */
  failed: boolean;
  /** The file's bytes have been read. */
  inspected: boolean;
}

interface Output extends CleanedPhoto {
  itemId: string;
  blob: Blob;
}

interface RunResult {
  outputs: Output[];
  files: MultiFile[];
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const px = (w: number, h: number) => `${w} × ${h} px`;

function MetaList({ items, testId, tag }: { items: MetaItem[]; testId: string; tag?: (item: MetaItem) => string | null }) {
  return (
    <ul data-testid={testId} className="flex flex-col gap-1.5 text-sm">
      {items.map((it) => (
        <li
          key={it.key}
          data-testid="meta-item"
          data-kind={it.kind}
          className={cn(
            'rounded-lg border px-2.5 py-1.5',
            it.kind === 'location'
              ? 'border-[var(--color-error)]/40 bg-[var(--color-error)]/5'
              : 'border-[var(--color-border)] bg-[var(--color-background)]',
          )}
        >
          <span className="block text-xs text-[var(--color-text-secondary)]">{it.label}</span>
          <span className="block break-words font-medium text-[var(--color-text-primary)]">{it.value}</span>
          {tag?.(it) && <span className="block text-xs font-medium text-[var(--color-error)]">{tag(it)}</span>}
        </li>
      ))}
    </ul>
  );
}

const keptText = (report: PhotoReport): string[] =>
  report.kept.map((k) =>
    k === 'colour profile'
      ? 'The colour profile stays, so the colours look the same.'
      : `A rotation note stays (the photo is stored ${ORIENTATION_TEXT[report.orientation] ?? 'sideways'}), so it still opens the right way up. It holds nothing else.`,
  );

export default function RemovePhotoLocationTool() {
  const [items, setItems] = useState<Item[]>([]);
  const [selected, setSelected] = useState(0);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const [step, setStep] = useState({ index: 0, count: 1 });
  const wide = useMediaQuery('(min-width: 1024px)');
  const phone = useMediaQuery(PHONE_QUERY);
  const run = useToolRun<RunResult>();
  const { invalidate } = run;

  const active = items.length > 0;
  const batch = items.length > 1;
  const index = Math.min(selected, Math.max(0, items.length - 1));
  const item = items[index] ?? null;

  /* ── Files ────────────────────────────────────────────────────────────── */

  const urls = useRef(new Map<string, string>());
  useEffect(() => {
    const map = urls.current;
    return () => {
      for (const url of map.values()) URL.revokeObjectURL(url);
    };
  }, []);

  const read = useCallback((added: Item[]) => {
    const patch = (id: string, next: Partial<Item>) => setItems((prev) => prev.map((p) => (p.id === id ? { ...p, ...next } : p)));
    for (const it of added) {
      inspectPhoto(it.file).then(
        (found) => patch(it.id, { mime: found?.mime ?? null, report: found?.report ?? null, inspected: true }),
        () => patch(it.id, { failed: true, inspected: true }),
      );
      loadImage(it.file).then(
        (info) => {
          urls.current.set(it.id, info.url);
          patch(it.id, { info });
        },
        () => patch(it.id, { failed: true }),
      );
    }
  }, []);

  const drop = useCallback((gone: Item[]) => {
    for (const it of gone) {
      const url = urls.current.get(it.id);
      if (url) URL.revokeObjectURL(url);
      urls.current.delete(it.id);
    }
  }, []);

  const newItems = (files: File[]): Item[] =>
    files.map((file) => ({ id: generateId(), file, info: null, mime: null, report: null, failed: false, inspected: false }));

  const addFiles = useCallback(
    (files: File[]) => {
      if (files.length === 0) return;
      invalidate();
      const added = newItems(files);
      setItems((prev) => {
        if (prev.length === 0) setSelected(0);
        return [...prev, ...added];
      });
      read(added);
    },
    [invalidate, read],
  );

  const replaceFile = useCallback(
    (files: File[]) => {
      if (files.length === 0) return;
      invalidate();
      const added = newItems(files);
      setItems((prev) => {
        drop(prev);
        return added;
      });
      setSelected(0);
      read(added);
    },
    [invalidate, read, drop],
  );

  const removeAll = useCallback(() => {
    invalidate();
    setItems((prev) => {
      drop(prev);
      return [];
    });
    setSelected(0);
  }, [invalidate, drop]);

  const removeOne = useCallback(
    (id: string) => {
      invalidate();
      setItems((prev) => {
        drop(prev.filter((p) => p.id === id));
        return prev.filter((p) => p.id !== id);
      });
    },
    [invalidate, drop],
  );

  /* ── The run ──────────────────────────────────────────────────────────── */

  const running = run.phase === 'running';
  const done = run.phase === 'done' && !!run.result;
  const loading = items.some((it) => !it.inspected || (!it.info && !it.failed));
  const unusable = items.find((it) => it.inspected && (it.failed || !it.mime));

  const clean = useCallback(() => {
    if (!active || loading || unusable) return;
    const list = items;
    void run.start(async () => {
      // Let "Removing…" paint before the first photo is read.
      await new Promise((resolve) => setTimeout(resolve, 0));
      const outputs: Output[] = [];
      for (const [i, it] of list.entries()) {
        setStep({ index: i, count: list.length });
        try {
          const cleaned = await cleanPhoto(it.file.name, it.file);
          outputs.push({ ...cleaned, itemId: it.id, blob: new Blob([cleaned.bytes as BlobPart], { type: cleaned.mime }) });
        } catch (err) {
          throw new Error(`${it.file.name} could not be cleaned${err instanceof Error && err.message ? `: ${err.message}` : '.'}`, { cause: err });
        }
      }
      const names = uniqueNames(outputs.map((o) => o.name));
      outputs.forEach((o, i) => (o.name = names[i]));
      return { outputs, files: outputs.map((o) => ({ name: o.name, blob: o.blob })) };
    });
  }, [active, loading, unusable, items, run]);

  const result = run.result;
  const resultFiles = result?.files ?? NO_FILES;
  const downloads = useMultiFileDownload({
    files: resultFiles,
    zipName: 'clean-photos.zip',
    noun: { one: 'photo', other: 'photos' },
    folderStartIn: 'pictures',
  });
  const output = done ? (result!.outputs.find((o) => o.itemId === item?.id) ?? null) : null;

  /* ── Stage ────────────────────────────────────────────────────────────── */

  const located = items.filter((it) => it.report?.hasLocation).length;
  const typeName = item?.mime ? formatName(item.mime) : null;
  let stageStatus = '';
  if (item) {
    if (item.failed) stageStatus = `${item.file.name} could not be read as a photo.`;
    else if (item.inspected && !item.mime) stageStatus = `${item.file.name} is not a photo this tool takes (${CLEAN_INPUTS}).`;
    else if (!item.info || !item.inspected) stageStatus = 'Reading the photo…';
    else if (running) stageStatus = batch ? `Cleaning ${step.index + 1} of ${step.count}…` : 'Cleaning…';
    else if (output) stageStatus = `${output.name}: ${output.resaved ? 'saved as a JPEG' : 'the picture is unchanged'} · ${formatBytes(output.blob.size)}`;
    else
      stageStatus = `Your photo (${typeName}${item.info ? `, ${px(item.info.width, item.info.height)}` : ''}, ${formatBytes(item.file.size)}). ${
        item.report?.hasLocation ? 'It says where it was taken.' : 'No location was found in it.'
      }`;
  }

  const stage = item ? (
    <ImageStage
      src={item.info?.url ?? null}
      alt={`Your photo: ${item.file.name}`}
      naturalWidth={item.info?.width ?? 0}
      naturalHeight={item.info?.height ?? 0}
      beforeLabel={typeName ? `Your photo (${typeName})` : 'Your photo'}
      placeholder={item.failed ? 'This file could not be shown as a photo' : 'Reading the photo…'}
      items={items.map((it) => ({ id: it.id, name: it.file.name, thumbSrc: it.info?.url ?? null }))}
      selected={index}
      onSelect={setSelected}
      footer={
        <p data-testid="stage-status" aria-live="polite" className="line-clamp-2 text-xs text-[var(--color-text-secondary)]">
          {stageStatus}
        </p>
      }
    />
  ) : null;

  /* ── Controls: what the photo holds ───────────────────────────────────── */

  const heading = 'text-sm font-semibold text-[var(--color-text-primary)]';
  const note = 'text-xs leading-5 text-[var(--color-text-secondary)]';
  const report = item?.report ?? null;
  const heic = item?.mime === 'image/heic';

  const controls = (
    <div className="flex flex-col gap-5 p-3 sm:p-4" inert={running}>
      <section className="flex flex-col gap-2" aria-labelledby="rpl-found-heading">
        <h3 id="rpl-found-heading" className={heading}>
          {item ? `What ${item.file.name} holds` : 'What the photo holds'}
        </h3>
        {!report ? (
          <p className={note}>{item?.inspected ? 'Nothing could be read from this file.' : 'Reading the photo…'}</p>
        ) : report.items.length === 0 ? (
          <p data-testid="nothing-found" className="text-sm text-[var(--color-text-secondary)]">
            No location, date, camera or other details were found in this file.
          </p>
        ) : (
          <>
            <MetaList items={report.items} testId="found-list" tag={(it) => (it.kind === 'location' ? 'This will be removed' : null)} />
            <p className={note}>Everything listed here is removed from the clean copy.</p>
          </>
        )}
        {report &&
          keptText(report).map((t) => (
            <p key={t} className={note} data-testid="kept-note">
              {t}
            </p>
          ))}
        {heic && (
          <p className={note} data-testid="heic-note">
            A HEIC photo is saved as a JPEG (quality {HEIC_JPEG_QUALITY}), so its picture is re-saved. The other formats are
            cleaned without re-saving the picture.
          </p>
        )}
      </section>

      {batch && (
        <section className="flex flex-col gap-2" aria-labelledby="rpl-files-heading">
          <h3 id="rpl-files-heading" className={heading}>
            Photos ({items.length})
          </h3>
          <ul className="flex flex-col gap-1">
            {items.map((it, i) => (
              <li key={it.id} data-testid="file-row" className="flex items-center gap-2 text-xs">
                <button
                  type="button"
                  onClick={() => setSelected(i)}
                  aria-current={i === index ? 'true' : undefined}
                  className={cn(
                    'min-w-0 flex-1 truncate rounded px-1 py-1 text-left',
                    i === index ? 'font-semibold text-[var(--color-primary)]' : 'text-[var(--color-text-primary)]',
                  )}
                >
                  {it.file.name}
                </button>
                <span className="shrink-0 text-[var(--color-text-secondary)]">
                  {it.report ? (it.report.hasLocation ? 'has a location' : it.report.items.length ? 'has details' : 'nothing found') : '…'}
                </span>
                <button
                  type="button"
                  onClick={() => removeOne(it.id)}
                  aria-label={`Remove ${it.file.name}`}
                  data-testid="file-remove"
                  className="flex size-7 shrink-0 items-center justify-center rounded text-[var(--color-text-secondary)] hover:text-[var(--color-text-primary)]"
                >
                  <X className="size-4" aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <DropZone accept={ACCEPTED} multiple onFiles={addFiles} compact compactLabel="Add photos" hint={CLEAN_INPUTS} />

      <p className={note}>
        Your original file is not changed: you get a copy. Copies of the photo that were sent or posted earlier still have
        their data. Nothing is uploaded: the photo is read and rewritten in this browser.
      </p>
    </div>
  );

  /* ── Result: what was removed, and the check ──────────────────────────── */

  const left = output ? output.after.items : [];
  const resultPanel =
    done && result ? (
      <div className="flex flex-col gap-4 p-3 sm:p-4" data-testid="result-panel">
        {output && (
          <section aria-labelledby="rpl-removed-heading" className="flex flex-col gap-2">
            <h3 id="rpl-removed-heading" className={heading} data-testid="facts-heading">
              {output.name}
            </h3>
            <p
              className={cn('text-sm font-medium', left.length === 0 ? 'text-[var(--color-success)]' : 'text-[var(--color-error)]')}
              data-testid="verify"
              data-left={left.length}
            >
              {left.length === 0
                ? 'Checked: the new file was read again and no location, date, camera or other details are in it.'
                : `Checked: the new file was read again and ${plural(left.length, 'detail')} remain.`}
            </p>
            {output.before.items.length === 0 ? (
              <p className="text-sm text-[var(--color-text-secondary)]" data-testid="removed-none">
                There was nothing to remove from this photo.
              </p>
            ) : (
              <>
                <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-secondary)]">Removed</h4>
                <MetaList items={output.before.items} testId="removed-list" />
              </>
            )}
            {left.length > 0 && <MetaList items={left} testId="left-list" />}
            {keptText(output.after).map((t) => (
              <p key={t} className={note}>
                {t}
              </p>
            ))}
            <p className={note} data-testid="picture-note">
              {output.resaved
                ? `The picture was re-saved as a JPEG at quality ${HEIC_JPEG_QUALITY}, so the file is a new one.`
                : 'The picture itself was copied as it is, not re-saved: every pixel is identical to your original.'}
            </p>
            <p className={note}>
              {formatBytes(item!.file.size)} → {formatBytes(output.blob.size)}
            </p>
          </section>
        )}

        {batch && (
          <section aria-labelledby="rpl-batch-heading" className="flex flex-col gap-1.5">
            <h3 id="rpl-batch-heading" className={heading}>
              {plural(result.outputs.length, 'photo')} cleaned
            </h3>
            <ul data-testid="batch-facts" className="flex flex-col gap-0.5 text-xs">
              {result.outputs.map((o, i) => (
                <li key={o.itemId}>
                  <button
                    type="button"
                    data-testid="batch-fact"
                    onClick={() => setSelected(i)}
                    aria-current={i === index ? 'true' : undefined}
                    className={cn(
                      'w-full rounded px-1 py-1 text-left',
                      i === index ? 'font-semibold text-[var(--color-primary)]' : 'text-[var(--color-text-secondary)]',
                    )}
                  >
                    {o.name} · {o.before.hasLocation ? 'location removed' : o.before.items.length ? 'details removed' : 'nothing to remove'}
                  </button>
                </li>
              ))}
            </ul>
            <MultiFileDownload
              files={resultFiles}
              zipName="clean-photos.zip"
              noun={{ one: 'photo', other: 'photos' }}
              listLabel="Your clean photos"
              folderStartIn="pictures"
              controller={downloads}
              hidePrimary
            />
          </section>
        )}

        <NextStep href="/compress-image/" label="Compress Image">
          Want the photo smaller too?
        </NextStep>
      </div>
    ) : undefined;

  /* ── What the visitor is told ─────────────────────────────────────────── */

  const actionLabel = batch ? `Clean ${items.length} photos` : 'Remove location and details';
  const beside = wide ? 'on the right' : 'below';
  let prompt: string;
  let promptTone: 'info' | 'success' | 'error' = 'info';
  if (loading) prompt = batch ? 'Reading your photos…' : 'Reading your photo…';
  else if (unusable) {
    prompt = `${unusable.file.name} cannot be cleaned: choose a ${CLEAN_INPUTS} photo, or remove it.`;
    promptTone = 'error';
  } else if (running) prompt = batch ? 'Cleaning your photos…' : 'Cleaning your photo…';
  else if (run.phase === 'error') {
    prompt = 'The photo could not be cleaned. Try again.';
    promptTone = 'error';
  } else if (done) {
    prompt = batch ? 'Choose a photo above to see what was removed, then download them.' : 'See what was removed, then download the clean photo.';
    promptTone = 'success';
  } else if (phone && !optionsOpen) prompt = `Open Options to see what is stored, then press ${actionLabel}.`;
  else if (located)
    prompt = `${plural(located, 'photo')} ${located === 1 ? 'says' : 'say'} where ${located === 1 ? 'it was' : 'they were'} taken. See what is stored ${beside}, then press ${actionLabel}.`;
  else prompt = `See what is stored ${beside}, then press ${actionLabel}.`;

  const disabledReason = loading ? 'Reading the photo…' : unusable ? `${unusable.file.name} is not a photo this tool takes` : null;
  const progress = Math.round(((step.index + (running ? 0.5 : 1)) / Math.max(1, step.count)) * 100);

  const single = result && result.outputs.length === 1 ? result.outputs[0] : null;
  const download = single
    ? { label: 'Download', onDownload: () => downloadBlob(single.blob, single.name), ariaLabel: `Download ${single.name}` }
    : {
        label: downloads.primaryLabel,
        onDownload: downloads.handlePrimary,
        ariaLabel: downloads.primaryAriaLabel,
        busyLabel: downloads.primaryBusyLabel,
        doneLabel: downloads.primaryDoneLabel,
      };
  const summary = result
    ? single
      ? `${single.name} · ${formatBytes(single.blob.size)}`
      : `${plural(result.outputs.length, 'clean photo')} · ${formatBytes(result.outputs.reduce((s, o) => s + o.blob.size, 0))}`
    : undefined;

  return (
    <ToolWorkspace
      toolId="remove-photo-location"
      active={active}
      empty={<DropZone accept={ACCEPTED} multiple onFiles={addFiles} hint={`${CLEAN_INPUTS} · single or batch`} />}
      title={batch ? 'Clean these photos' : 'Clean this photo'}
      prompt={prompt}
      promptTone={promptTone}
      optionsOpen={optionsOpen}
      onOptionsOpenChange={setOptionsOpen}
      fileBar={
        batch ? (
          <WorkspaceFileBar
            files={items.map((it) => it.file)}
            noun="photo"
            onAdd={addFiles}
            onRemove={removeAll}
            accept={ACCEPTED}
            disabled={running}
          />
        ) : item ? (
          <WorkspaceFileBar
            file={item.file}
            extra={item.info ? `${typeName ? `${typeName} · ` : ''}${px(item.info.width, item.info.height)}` : undefined}
            onRemove={removeAll}
            onReplace={replaceFile}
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
          label={actionLabel}
          runningLabel="Removing…"
          onRun={clean}
          disabledReason={disabledReason}
          hint={`Saves a clean copy of ${batch ? 'each photo' : 'the photo'} (name-clean): the same picture without its location, date or camera details.`}
          progress={progress}
          progressLabel={batch ? `Cleaning ${step.index + 1} of ${step.count}` : run.progressLabel}
          onCancel={run.cancel}
          download={download}
          handoff={single ? { blob: single.blob, name: single.name } : undefined}
          summary={summary}
          onEditAgain={invalidate}
          error={run.error}
        />
      }
    />
  );
}
