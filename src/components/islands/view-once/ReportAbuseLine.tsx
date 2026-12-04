/**
 * A plain line on how to report a link that is being misused. The only contact
 * the site publishes is its GitHub issue tracker (see the privacy page), so that
 * is what this points to.
 */
export function ReportAbuseLine({ className = '' }: { className?: string }) {
  return (
    <p data-testid="report-abuse" className={`text-xs text-[var(--color-text-muted)] ${className}`}>
      To report a link that is being misused, open an issue on{' '}
      <a
        href="https://github.com/lakshaysangwan/DocuKit/issues"
        target="_blank"
        rel="noopener noreferrer"
        className="underline hover:text-[var(--color-text-primary)]"
      >
        GitHub
      </a>
      . Do not include the link&apos;s key in the report.
    </p>
  );
}
