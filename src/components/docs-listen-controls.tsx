'use client';

import { HeadphonesIcon, PauseIcon, StopIcon } from '@phosphor-icons/react';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';

const RATE_KEY = 'ym-docs-listen-rate';
const RATES = [1.25, 1.5, 2] as const;

function extractSpeakableChunks(): string[] {
  const root =
    document.getElementById('nd-page') ??
    document.querySelector('main article') ??
    document.querySelector('main');
  if (!root) return [];

  const chunks: string[] = [];
  const seen = new Set<string>();

  const pushClean = (raw: string) => {
    const cleaned = raw
      .replace(/https?:\/\/\S+/g, '')
      .replace(/[`*_#>~|]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (cleaned.length < 2 || seen.has(cleaned)) return;
    seen.add(cleaned);
    chunks.push(cleaned);
  };

  // Also support same-origin HTML file preview iframe if present
  const iframe = root.querySelector('iframe') as HTMLIFrameElement | null;
  let targetRoot: ParentNode = root;
  if (iframe?.contentDocument?.body && iframe.contentDocument.body.innerText.trim().length > 40) {
    const pageTitle = root.querySelector('h1')?.textContent;
    if (pageTitle) pushClean(pageTitle);
    targetRoot = iframe.contentDocument.body;
  }

  const nodes = targetRoot.querySelectorAll('h1, h2, h3, p, li');
  nodes.forEach((el) => {
    if (
      el.closest(
        'pre, table, .ant-table-wrapper, nav, header .docs-panel-bar, button, script, style, svg',
      )
    ) {
      return;
    }
    // Skip parent <li> text duplication if it contains nested <ul>/<ol>
    if (el.tagName === 'LI' && el.querySelector('ul, ol')) {
      const clone = el.cloneNode(true) as HTMLElement;
      clone.querySelectorAll('ul, ol, pre, table').forEach((c) => c.remove());
      pushClean(clone.textContent ?? '');
      return;
    }
    pushClean(el.textContent ?? '');
  });

  return chunks.slice(0, 80);
}

function pickPreferredVoice(textSample: string): SpeechSynthesisVoice | undefined {
  if (typeof window === 'undefined' || !('speechSynthesis' in window)) return undefined;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return undefined;
  const cjkCount = (textSample.match(/[\u4e00-\u9fff]/g) ?? []).length;
  const wantZh = cjkCount >= Math.min(8, Math.ceil(textSample.length * 0.08));
  if (wantZh) {
    return (
      voices.find((v) => /Tingting|Meijia|Sinji/i.test(v.name) && /zh/i.test(v.lang)) ??
      voices.find((v) => /zh-CN|zh-TW/i.test(v.lang) && v.localService) ??
      voices.find((v) => /zh/i.test(v.lang))
    );
  }
  return (
    voices.find((v) => /Samantha|Ava|Alex/i.test(v.name) && /en/i.test(v.lang)) ??
    voices.find((v) => /^en/i.test(v.lang))
  );
}

export function DocsListenControls({
  compact = false,
}: {
  filePath?: string;
  workspaceRoot?: string;
  compact?: boolean;
}) {
  const pathname = usePathname();
  const [state, setState] = useState<'idle' | 'playing' | 'paused'>('idle');
  const [rate, setRate] = useState<number>(1.5);
  const [progress, setProgress] = useState<{ current: number; total: number }>({
    current: 0,
    total: 0,
  });

  const chunksRef = useRef<string[]>([]);
  const idxRef = useRef<number>(0);
  const rateRef = useRef<number>(1.5);
  const activeSessionRef = useRef<number>(0);

  useEffect(() => {
    try {
      const saved = Number(window.localStorage.getItem(RATE_KEY));
      if (RATES.includes(saved as (typeof RATES)[number])) {
        setRate(saved);
        rateRef.current = saved;
      }
    } catch {
      // ignore
    }
  }, []);

  // Stop speech whenever navigating to another doc or unmounting
  useEffect(() => {
    activeSessionRef.current += 1;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setState('idle');
    setProgress({ current: 0, total: 0 });
    return () => {
      activeSessionRef.current += 1;
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    };
  }, [pathname]);

  function speakAt(index: number, sessionId: number) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    const list = chunksRef.current;
    if (sessionId !== activeSessionRef.current || index >= list.length) {
      setState('idle');
      setProgress({ current: 0, total: 0 });
      return;
    }
    idxRef.current = index;
    setProgress({ current: index + 1, total: list.length });

    const utterance = new SpeechSynthesisUtterance(list[index]);
    const voice = pickPreferredVoice(list.slice(0, 5).join(' '));
    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang;
    } else {
      utterance.lang = 'zh-CN';
    }
    utterance.rate = rateRef.current;
    utterance.onend = () => {
      if (sessionId !== activeSessionRef.current) return;
      speakAt(index + 1, sessionId);
    };
    utterance.onerror = () => {
      if (sessionId !== activeSessionRef.current) return;
      setState('idle');
    };
    window.speechSynthesis.speak(utterance);
  }

  function handleTogglePlay() {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (state === 'playing') {
      window.speechSynthesis.pause();
      setState('paused');
      return;
    }
    if (state === 'paused') {
      window.speechSynthesis.resume();
      setState('playing');
      return;
    }
    const extracted = extractSpeakableChunks();
    if (!extracted.length) return;
    window.speechSynthesis.cancel();
    chunksRef.current = extracted;
    const sessionId = ++activeSessionRef.current;
    setState('playing');
    speakAt(0, sessionId);
  }

  function handleStop() {
    activeSessionRef.current += 1;
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    setState('idle');
    setProgress({ current: 0, total: 0 });
  }

  function handleCycleRate() {
    const nextIdx = (RATES.indexOf(rate as (typeof RATES)[number]) + 1) % RATES.length;
    const nextRate = RATES[nextIdx];
    setRate(nextRate);
    rateRef.current = nextRate;
    try {
      window.localStorage.setItem(RATE_KEY, String(nextRate));
    } catch {
      // ignore
    }
    if (state === 'playing' && typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const currentIdx = idxRef.current;
      const sessionId = ++activeSessionRef.current;
      window.speechSynthesis.cancel();
      speakAt(currentIdx, sessionId);
    }
  }

  if (compact) {
    return (
      <button
        type="button"
        onClick={handleTogglePlay}
        title={state === 'playing' ? '暂停朗读' : `倍速听本页 (${rate}x)`}
        className="inline-flex items-center gap-1 rounded-md border border-[var(--ym-line)] bg-[var(--ym-paper)] px-2 py-1 font-medium text-[12px] text-[var(--ym-ink)] shadow-2xs transition-colors hover:bg-[var(--ym-card)]"
      >
        {state === 'playing' ? (
          <PauseIcon size={13} weight="fill" />
        ) : (
          <HeadphonesIcon size={13} weight="bold" />
        )}
        <span>{state === 'playing' ? `${progress.current}/${progress.total}` : '听本页'}</span>
      </button>
    );
  }

  return (
    <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
      <button
        type="button"
        onClick={handleTogglePlay}
        title="自动跳过表格与代码块，只读标题与核心要点"
        className="inline-flex h-7 items-center gap-1.5 rounded-md border border-[var(--ym-line)] bg-[var(--ym-paper)] px-2.5 font-medium text-[12px] text-[var(--ym-ink)] transition-colors hover:bg-[var(--ym-card)]"
      >
        {state === 'playing' ? (
          <>
            <PauseIcon size={13} weight="fill" />
            <span>
              暂停 {progress.current}/{progress.total}
            </span>
          </>
        ) : state === 'paused' ? (
          <>
            <HeadphonesIcon size={13} weight="fill" />
            <span>
              继续 {progress.current}/{progress.total}
            </span>
          </>
        ) : (
          <>
            <HeadphonesIcon size={13} weight="bold" />
            <span>听本页</span>
          </>
        )}
      </button>

      <button
        type="button"
        onClick={handleCycleRate}
        title="切换朗读倍速"
        className="inline-flex h-7 items-center rounded-md border border-[var(--ym-line)] bg-[var(--ym-card)] px-2 font-mono font-medium text-[11.5px] text-[var(--ym-muted)] tabular-nums transition-colors hover:text-[var(--ym-ink)]"
      >
        {rate}x
      </button>

      {state !== 'idle' ? (
        <button
          type="button"
          onClick={handleStop}
          title="停止朗读"
          aria-label="停止朗读"
          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[var(--ym-line)] bg-[var(--ym-paper)] text-[var(--ym-muted)] transition-colors hover:text-[var(--ym-ink)]"
        >
          <StopIcon size={12} weight="fill" />
        </button>
      ) : null}
    </div>
  );
}
