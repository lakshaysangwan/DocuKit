import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

/** Bits View-Once Image and One-Time Note both use in their option panels. */

export const choice = (on: boolean) =>
  cn(
    'h-9 rounded-lg border px-3 text-sm font-medium transition-colors',
    on
      ? 'border-[var(--color-primary)] bg-[var(--color-primary)]/5 text-[var(--color-primary)]'
      : 'border-[var(--color-border)] text-[var(--color-text-primary)] hover:bg-[var(--color-background)]',
  );

export function expiryText(at: number) {
  return new Date(at).toLocaleString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

/** False while the browser reports no network. Starts true so the server and client render match. */
export function useOnline() {
  const [online, setOnline] = useState(true);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    update();
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  return online;
}

export const STRENGTH_COLOUR = ['#dc2626', '#ea580c', '#ca8a04', '#16a34a', '#15803d'];
