import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { TriangleAlert } from 'lucide-react';
import { fileHasSignature, SIGNATURE_WARNING } from '@/lib/pdf-signature';
import { useWorkspace } from './ToolWorkspace';

const isPdf = (f: File) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name);

/**
 * Amber note under the step prompt when a PDF the visitor opened carries a
 * digital signature: every tool here saves a changed copy, which removes it.
 * A cheap byte check, made once per file, in the visitor's browser; it works
 * the same whether the file was dropped or carried over from another tool.
 * Test id: `signature-warning`.
 */
export default function SignatureNotice({ files }: { files: File[] }) {
  const workspace = useWorkspace();
  const [signed, setSigned] = useState(false);
  // One stable key per set of files, so a re-render does not re-read them.
  const key = files.map((f) => `${f.name}:${f.size}:${f.lastModified}`).join('|');

  useEffect(() => {
    let alive = true;
    setSigned(false);
    const pdfs = files.filter(isPdf);
    void Promise.all(pdfs.map((f) => fileHasSignature(f))).then((found) => {
      if (alive) setSigned(found.some(Boolean));
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  if (!signed || !workspace?.noticeEl) return null;
  return createPortal(
    <p
      role="status"
      data-testid="signature-warning"
      className="flex items-start gap-2 border-b border-[var(--color-warning)]/40 bg-[var(--color-warning)]/10 px-3 py-2 text-sm text-[var(--color-text-primary)] sm:px-4"
    >
      <TriangleAlert className="mt-0.5 size-4 shrink-0 text-[var(--color-text-primary)]" aria-hidden="true" />
      <span>{SIGNATURE_WARNING}</span>
    </p>,
    workspace.noticeEl,
  );
}
