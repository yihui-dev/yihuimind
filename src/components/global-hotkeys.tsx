'use client';

import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';

type EnabledModules = {
  inbox: boolean;
  skills: boolean;
  marketing: boolean;
  dashboard: boolean;
  xBookmarks: boolean;
};

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  if (target.closest('[contenteditable="true"], [role="dialog"], [role="combobox"]')) {
    return true;
  }
  return false;
}

export function GlobalHotkeys({
  modules = { inbox: true, skills: true, marketing: true, dashboard: true, xBookmarks: true },
}: {
  modules?: EnabledModules;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [chordArmed, setChordArmed] = useState(false);
  const timerRef = useRef<number | null>(null);

  const { digitRoutes, chordRoutes } = useMemo(() => {
    const entries = [
      { key: 'h', href: '/', label: '首页', enabled: true },
      { key: 'b', href: '/board', label: '看板', enabled: true },
      { key: 'i', href: '/inbox', label: '待拍板', enabled: modules.inbox },
      { key: 'm', href: '/marketing', label: '营销', enabled: modules.marketing },
      { key: 'd', href: '/dashboard', label: '数据', enabled: modules.dashboard },
      { key: 't', href: '/timeline', label: '时间线', enabled: true },
      { key: 'x', href: '/x-bookmarks', label: 'X 收藏', enabled: modules.xBookmarks },
      { key: 'l', href: '/docs', label: '文档', enabled: true },
      { key: 's', href: '/skills', label: 'Skills', enabled: modules.skills },
    ].filter((item) => item.enabled);

    const digits: Record<string, string> = {};
    const chords: Record<string, { href: string; label: string }> = {};
    entries.forEach((entry, idx) => {
      digits[`Digit${idx + 1}`] = entry.href;
      chords[entry.key] = { href: entry.href, label: entry.label };
    });
    return { digitRoutes: digits, chordRoutes: chords };
  }, [modules.dashboard, modules.inbox, modules.marketing, modules.skills, modules.xBookmarks]);

  useEffect(() => {
    function disarm() {
      setChordArmed(false);
      if (timerRef.current != null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented || event.isComposing) return;
      if (isEditableElement(event.target)) {
        disarm();
        return;
      }

      if (event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
        const dest = digitRoutes[event.code];
        if (dest) {
          event.preventDefault();
          disarm();
          if (pathname !== dest) {
            router.push(dest);
          }
          return;
        }
      }

      if (event.altKey || event.metaKey || event.ctrlKey) {
        disarm();
        return;
      }

      const key = event.key.toLowerCase();
      if (chordArmed) {
        event.preventDefault();
        disarm();
        if (event.key === 'Escape') return;
        const target = chordRoutes[key];
        if (target && pathname !== target.href) {
          router.push(target.href);
        }
        return;
      }

      if (key === 'g' && !event.shiftKey && !event.repeat) {
        setChordArmed(true);
        if (timerRef.current != null) {
          window.clearTimeout(timerRef.current);
        }
        timerRef.current = window.setTimeout(() => {
          setChordArmed(false);
          timerRef.current = null;
        }, 1100);
      }
    }

    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (timerRef.current != null) {
        window.clearTimeout(timerRef.current);
      }
    };
  }, [chordArmed, chordRoutes, digitRoutes, pathname, router]);

  if (!chordArmed) return null;

  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex flex-wrap items-center gap-1.5 rounded-xl border border-border bg-background/95 px-3 py-2 text-[12px] text-foreground shadow-lg backdrop-blur-sm"
    >
      <kbd className="rounded bg-foreground px-1.5 py-0.5 font-mono font-semibold text-[11px] text-background">
        g
      </kbd>
      <span className="text-muted-foreground">→</span>
      {Object.entries(chordRoutes).map(([k, { label }]) => (
        <span key={k} className="inline-flex items-center gap-1 text-[11.5px]">
          <kbd className="rounded border border-border bg-muted px-1 py-0.5 font-mono text-[10.5px]">
            {k}
          </kbd>
          <span className="text-muted-foreground">{label}</span>
        </span>
      ))}
    </div>
  );
}
