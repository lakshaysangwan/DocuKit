import { useCallback, useEffect, useState } from 'react';
import DropZone from '@/components/islands/shared/DropZone';
import NextStep from '@/components/islands/shared/NextStep';
import ToolWorkspace from '@/components/islands/workspace/ToolWorkspace';
import ActionBar from '@/components/islands/workspace/ActionBar';
import WorkspaceFileBar from '@/components/islands/workspace/WorkspaceFileBar';
import PageViewer from '@/components/islands/workspace/PageViewer';
import PageRail from '@/components/islands/workspace/PageRail';
import { LockedStage, StageCaption } from '@/components/islands/protect-pdf/security-ui';
import { useToolRun } from '@/components/islands/workspace/use-tool-run';
import { usePdfDocument } from '@/hooks/use-pdf-document';
import { useMediaQuery } from '@/hooks/use-media-query';
import { PHONE_QUERY } from '@/lib/viewport';
import { notifyPdfLoadError } from '@/lib/notify';
import { downloadBlob } from '@/lib/download';
import { suffixedName } from '@/lib/output-name';
import { inspectPdfMetadata, removePdfMetadata, removableCount, type MetaField, type PdfMetaReport } from '@/lib/pdf-metadata';
import { formatBytes, cn } from '@/lib/utils';

/**
 * Remove PDF Metadata, in the shared workspace.
 *
 * The file is read as soon as it is added and what it carries is listed in plain
 * words: the document information fields and the XMP metadata (both removed),
 * and what else it holds that this tool does not remove (said as "not removed").
 * "Remove metadata" saves name-clean.pdf, then reads that new file again and says
 * what, if anything, is left. Nothing is uploaded.
 */

const ACCEPT = ['application/pdf'];

interface Cleaned {
  file: File;
  before: PdfMetaReport;
  after: PdfMetaReport;
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const heading = 'text-sm font-semibold text-[var(--color-text-primary)]';
const note = 'text-xs leading-5 text-[var(--color-text-secondary)]';

/** Everything a report says this tool removes, as one list. */
function removable(report: PdfMetaReport): MetaField[] {
  const out = [...report.info];
  if (report.xmp) {
    out.push({
      key: 'xmp',
      label: 'XMP metadata',
      value: report.xmp.details.length ? 'Present (a second copy of the details below)' : 'Present',
    });
    for (const d of report.xmp.details) out.push({ ...d, label: `XMP: ${d.label}` });
  }
  if (report.otherXmp) {
    out.push({
      key: 'xmp-other',
      label: 'XMP metadata on pages, images and other parts',
      value: plural(report.otherXmp.count, 'stream'),
    });
    for (const d of report.otherXmp.details) out.push({ ...d, key: `other-${d.key}`, label: `XMP on a page or image: ${d.label}` });
  }
  return out;
}

function FieldList({ items, testId }: { items: MetaField[]; testId: string }) {
  return (
    <ul data-testid={testId} className="flex flex-col gap-1.5 text-sm">
      {items.map((it) => (
        <li key={it.key} data-testid="meta-item" className="rounded-lg border border-[var(--color-border)] bg-[var(--color-background)] px-2.5 py-1.5">
          <span className="block text-xs text-[var(--color-text-secondary)]">{it.label}</span>
          <span className="block break-words font-medium text-[var(--color-text-primary)]">{it.value}</span>
        </li>
      ))}
    </ul>
  );
}

function LeftList({ report, testId }: { report: PdfMetaReport; testId: string }) {
  return (
    <ul data-testid={testId} className="flex list-disc flex-col gap-1 pl-5 text-sm text-[var(--color-text-primary)]">
      {report.leftAlone.map((l) => (
        <li key={l.key} data-testid="left-alone-item" data-kind={l.key}>
          {l.text}
        </li>
      ))}
    </ul>
  );
}

export default function RemovePdfMetadataTool() {
  const [file, setFile] = useState<File | null>(null);
  const { status, doc, pageCount } = usePdfDocument(file);
  const [found, setFound] = useState<{ file: File; report: PdfMetaReport | null } | null>(null);
  const [pageIndex, setPageIndex] = useState(0);
  const [optionsOpen, setOptionsOpen] = useState(false);
  const wide = useMediaQuery('(min-width: 1024px)');
  const phone = useMediaQuery(PHONE_QUERY);
  const run = useToolRun<Cleaned>();
  const { invalidate } = run;

  // What the file carries, read from its bytes.
  useEffect(() => {
    if (!file) return;
    let live = true;
    file
      .arrayBuffer()
      .then((buffer) => inspectPdfMetadata(new Uint8Array(buffer)))
      .then(
        (report) => live && setFound({ file, report }),
        () => live && setFound({ file, report: null }),
      );
    return () => {
      live = false;
    };
  }, [file]);
  const report = found?.file === file ? found.report : null;
  const reading = !!file && found?.file !== file;

  useEffect(() => {
    if (status === 'error') {
      notifyPdfLoadError();
      setFile(null);
    }
  }, [status]);

  const encrypted = status === 'locked' || !!report?.encrypted;
  const unreadable = found?.file === file && !found?.report && status === 'ready';
  const done = run.phase === 'done' && !!run.result;
  const made = done ? run.result : null;

  const acceptFile = useCallback(
    (files: File[]) => {
      const next = files[0];
      if (!next) return;
      invalidate();
      setFile(next);
      setPageIndex(0);
    },
    [invalidate],
  );
  const removeFile = useCallback(() => {
    invalidate();
    setFile(null);
  }, [invalidate]);

  /* ── The run ──────────────────────────────────────────────────────────── */

  const outputName = suffixedName(file?.name ?? 'document', 'clean', 'pdf');
  const count = report ? removableCount(report) : 0;

  let disabledReason: string | null = null;
  if (encrypted) disabledReason = 'This PDF needs unlocking first. Use Unlock PDF, then come back.';
  else if (status !== 'ready' || reading) disabledReason = 'Opening your PDF…';
  else if (unreadable || !report) disabledReason = 'This PDF could not be read.';
  else if (count === 0) disabledReason = 'There is no document information or XMP metadata in this PDF to remove.';

  const clean = useCallback(() => {
    if (!file || !report || disabledReason) return;
    void run.start(async () => {
      // Let "Removing…" paint before the file is read.
      await new Promise((resolve) => setTimeout(resolve, 0));
      const bytes = new Uint8Array(await file.arrayBuffer());
      const out = await removePdfMetadata(bytes);
      const cleaned = new File([out as BlobPart], outputName, { type: 'application/pdf' });
      // Read the new file again, as it will be downloaded.
      const after = await inspectPdfMetadata(new Uint8Array(await cleaned.arrayBuffer()));
      return { file: cleaned, before: report, after };
    });
  }, [file, report, disabledReason, run, outputName]);

  const download = useCallback(() => {
    if (run.result) downloadBlob(run.result.file, run.result.file.name);
  }, [run.result]);

  /* ── Stage ────────────────────────────────────────────────────────────── */

  const index = Math.min(pageIndex, Math.max(pageCount - 1, 0));
  const goToPage = useCallback(
    (next: number) => {
      if (next >= 0 && next < pageCount) setPageIndex(next);
    },
    [pageCount],
  );

  const items = report ? removable(report) : [];

  // On a phone Options starts closed, so the result of reading the file (what it carries, what stays)
  // is shown under the page instead, without opening anything.
  const foundBlock = (
    <>
      <FieldList items={items} testId="found-list" />
      <p className={note}>Everything listed here is removed from the clean copy.</p>
    </>
  );
  const leftBlock = report && report.leftAlone.length > 0 && (
    <>
      <h3 id="rpm-left-heading" className={heading}>
        Also in this PDF
      </h3>
      <LeftList report={report} testId="left-alone-list" />
      <p className={note} data-testid="left-alone-note">
        This tool does not remove these: they belong to the document&apos;s content or behaviour.
      </p>
    </>
  );
  const phoneResult =
    phone && report && !encrypted && (items.length > 0 || report.leftAlone.length > 0) ? (
      <div
        data-testid="phone-found"
        tabIndex={0}
        role="region"
        aria-label="What this PDF carries"
        className="flex max-h-44 flex-col gap-2 overflow-y-auto border-b border-[var(--color-border)] p-3"
      >
        {items.length > 0 && (
          <>
            <h3 className={heading}>{file ? `What ${file.name} carries` : 'What the PDF carries'}</h3>
            {foundBlock}
          </>
        )}
        {leftBlock}
      </div>
    ) : null;

  const stage =
    status === 'locked' ? (
      <LockedStage title="This PDF asks for a password" testId="locked-stage">
        <p className={cn(note, 'max-w-sm')}>
          It cannot be shown or cleaned until it is unlocked.{' '}
          <a href="/unlock-pdf/" className="font-medium text-[var(--color-primary)] underline">
            Open Unlock PDF
          </a>
        </p>
      </LockedStage>
    ) : (
      <PageViewer
        doc={doc}
        pageIndex={index}
        onPageChange={goToPage}
        footer={
          <>
            {phoneResult}
          <StageCaption testId="stage-status">
            {made
              ? `${made.file.name} · ${formatBytes(made.file.size)}: the pages are unchanged.`
              : report
                ? count > 0
                  ? `Your PDF carries ${plural(count, 'item')} of metadata that will be removed.`
                  : 'No document information or XMP metadata was found in this PDF.'
                : 'Reading your PDF…'}
          </StageCaption>
          </>
        }
      />
    );
  const rail = <PageRail doc={doc} current={index} onSelect={goToPage} label="Pages" />;

  /* ── Controls: what the file carries ──────────────────────────────────── */

  const controls = (
    <div className="flex flex-col gap-5 p-3 sm:p-4" inert={run.phase === 'running'}>
      {encrypted && (
        <div role="alert" data-testid="needs-unlock" className="rounded-lg border border-[var(--color-error)]/30 bg-[var(--color-error)]/5 p-3 text-sm text-[var(--color-text-primary)]">
          <p className="font-medium">This PDF needs unlocking first.</p>
          <p className="mt-1 text-[var(--color-text-secondary)]">
            It has a password or restrictions, so its metadata cannot be read or changed here. Remove them with{' '}
            <a href="/unlock-pdf/" data-testid="unlock-link" className="font-medium text-[var(--color-primary)] underline">
              Unlock PDF
            </a>{' '}
            first, then clean the unlocked copy.
          </p>
        </div>
      )}
      {!encrypted && (
        <>
          <section className="flex flex-col gap-2" aria-labelledby="rpm-found-heading">
            <h3 id="rpm-found-heading" className={heading}>
              {file ? `What ${file.name} carries` : 'What the PDF carries'}
            </h3>
            {!report ? (
              <p className={note}>{unreadable ? 'Nothing could be read from this file.' : 'Reading your PDF…'}</p>
            ) : phone && !encrypted && items.length > 0 ? (
              <p className={note}>The list is shown under the page.</p>
            ) : items.length === 0 ? (
              <p data-testid="nothing-found" className="text-sm text-[var(--color-text-secondary)]">
                No document information (title, author, dates, programs) and no XMP metadata were found in this PDF.
              </p>
            ) : (
              foundBlock
            )}
          </section>

          {!phone && leftBlock && (
            <section className="flex flex-col gap-2" aria-labelledby="rpm-left-heading">
              {leftBlock}
            </section>
          )}
        </>
      )}

      <DropZone lockAware={false} accept={ACCEPT} multiple={false} onFiles={acceptFile} compact compactLabel="Choose another PDF" hint="PDF" />

      <p className={note}>
        Your original file is not changed: you get a copy. Copies you already sent keep their metadata. Nothing is uploaded: the
        PDF is read and rewritten in this browser.
      </p>
    </div>
  );

  /* ── Result: what was removed, and the check ──────────────────────────── */

  const leftItems = made ? removable(made.after) : [];
  const resultPanel = made ? (
    <div className="flex flex-col gap-4 p-3 sm:p-4" data-testid="result-panel">
      <section aria-labelledby="rpm-removed-heading" className="flex flex-col gap-2">
        <h3 id="rpm-removed-heading" className={heading} data-testid="facts-heading">
          {made.file.name}
        </h3>
        <p
          className={cn('text-sm font-medium', leftItems.length === 0 ? 'text-[var(--color-success)]' : 'text-[var(--color-error)]')}
          data-testid="verify"
          data-left={leftItems.length}
        >
          {leftItems.length === 0
            ? 'Checked: the new file was read again. Nothing left: no document information and no XMP metadata.'
            : `Checked: the new file was read again and ${plural(leftItems.length, 'item')} remain.`}
        </p>
        <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-secondary)]">Removed</h4>
        <FieldList items={removable(made.before)} testId="removed-list" />
        {leftItems.length > 0 && <FieldList items={leftItems} testId="remaining-list" />}
        {made.after.leftAlone.length > 0 && (
          <>
            <h4 className="text-xs font-semibold uppercase tracking-wide text-[var(--color-text-secondary)]">Not removed</h4>
            <LeftList report={made.after} testId="not-removed-list" />
          </>
        )}
        <p className={note} data-testid="pages-note">
          The pages were copied as they are ({plural(made.after.pageCount, 'page')}). {formatBytes(file?.size ?? 0)} → {formatBytes(made.file.size)}
        </p>
      </section>
      <NextStep href="/protect-pdf/" label="Protect PDF">
        Want a password on it too?
      </NextStep>
    </div>
  ) : undefined;

  /* ── What the visitor is told ─────────────────────────────────────────── */

  const beside = wide ? 'on the right' : 'below';
  let prompt: string;
  let promptTone: 'info' | 'success' | 'error' = 'info';
  if (encrypted) {
    prompt = 'This PDF needs unlocking first. Use Unlock PDF, then come back.';
    promptTone = 'error';
  } else if (status !== 'ready' || reading) prompt = 'Reading your PDF…';
  else if (run.phase === 'running') prompt = 'Removing the metadata…';
  else if (run.phase === 'error') {
    prompt = 'The metadata could not be removed. Try again.';
    promptTone = 'error';
  } else if (made) {
    prompt = 'See what was removed, then download the clean PDF.';
    promptTone = 'success';
  } else if (unreadable) {
    prompt = 'This PDF could not be read.';
    promptTone = 'error';
  } else if (count === 0) prompt = 'This PDF has no document information or XMP metadata to remove.';
  else if (phone) prompt = 'See what is stored under the page, then press Remove metadata.';
  else prompt = `See what is stored ${beside}, then press Remove metadata.`;

  const summary = made ? `${made.file.name} · ${formatBytes(made.file.size)} · ${plural(made.after.pageCount, 'page')}` : undefined;

  return (
    <ToolWorkspace
      toolId="remove-pdf-metadata"
      active={!!file}
      empty={<DropZone lockAware={false} accept={ACCEPT} multiple={false} onFiles={acceptFile} hint="PDF to clean" />}
      title="Clean this PDF"
      prompt={prompt}
      promptTone={promptTone}
      optionsOpen={optionsOpen}
      onOptionsOpenChange={setOptionsOpen}
      fileBar={
        file ? (
          <WorkspaceFileBar
            file={file}
            extra={pageCount > 0 ? plural(pageCount, 'page') : status === 'locked' ? 'Locked' : undefined}
            onRemove={removeFile}
            onReplace={acceptFile}
            accept={ACCEPT}
            lockAware={false}
            disabled={run.phase === 'running'}
          />
        ) : null
      }
      stage={stage}
      rail={rail}
      controls={controls}
      result={resultPanel}
      action={
        <ActionBar
          phase={run.phase}
          label="Remove metadata"
          runningLabel="Removing…"
          onRun={clean}
          disabledReason={disabledReason}
          hint="Saves a clean copy (name-clean.pdf): the same pages without the document information or XMP metadata."
          progress={run.progress}
          progressLabel={run.progressLabel}
          onCancel={run.cancel}
          download={{ label: 'Download PDF', onDownload: download, ariaLabel: `Download PDF: ${outputName}` }}
          handoff={made ? { blob: made.file, name: made.file.name, pages: made.after.pageCount } : undefined}
          summary={summary}
          onEditAgain={invalidate}
          error={run.error}
        />
      }
    />
  );
}
