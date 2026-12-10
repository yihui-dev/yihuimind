'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useTransition } from 'react';

/** Refresh server metadata gently (30s idle + immediate on tab wakeup) without replacing client state. */
export function RuntimeRefresh({ intervalMs = 30_000 }: { intervalMs?: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const pendingRef = useRef(pending);
  const lastRefreshRef = useRef(Date.now());
  pendingRef.current = pending;

  useEffect(() => {
    const triggerRefresh = (minGapMs = 5_000) => {
      if (document.hidden || pendingRef.current) return;
      if (Date.now() - lastRefreshRef.current < minGapMs) return;
      const active = document.activeElement;
      if (
        active instanceof HTMLElement &&
        (active.matches('input, textarea, select, [role="textbox"], [contenteditable="true"]') ||
          active.isContentEditable ||
          active.closest('form, [role="dialog"]'))
      ) {
        return;
      }
      lastRefreshRef.current = Date.now();
      startTransition(() => router.refresh());
    };

    const timer = window.setInterval(() => triggerRefresh(intervalMs - 500), intervalMs);
    const onWake = () => {
      if (!document.hidden) triggerRefresh(4_000);
    };
    document.addEventListener('visibilitychange', onWake);
    window.addEventListener('focus', onWake);

    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onWake);
      window.removeEventListener('focus', onWake);
    };
  }, [router, intervalMs]);

  return null;
}
