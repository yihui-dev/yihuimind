'use client';

import {
  ArrowClockwiseIcon,
  ArrowSquareOutIcon,
  BookmarkSimpleIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CheckIcon,
  ClockCounterClockwiseIcon,
  DownloadSimpleIcon,
  FilmStripIcon,
  ImageIcon,
  LightningIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  WarningCircleIcon,
  XIcon,
} from '@phosphor-icons/react';
import Link from 'next/link';
import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog,
  DialogDescription,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from '@/components/ui/dialog';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control';
import { Separator } from '@/components/ui/separator';
import { useLocale, usePick } from '@/components/locale-provider';
import { getWorkspaceTimezone, yihuimindConfig } from '@/lib/config';
import { formatChineseDateTime, formatDisplayDate } from '@/lib/date-format';
import { getShanghaiTodayStr } from '@/lib/mainline-board';
import type { BookmarkRun, BookmarkStore, XBookmark } from '@/lib/x-bookmarks';
import { cn } from '@/lib/utils';

type ContentFilter = 'all' | 'image' | 'video' | 'text' | 'quote';
type SortMode = 'saved' | 'published';

export interface XBookmarksInitialPreview {
  total: number;
  accounts: string[];
  runs: BookmarkRun[];
  unavailableCount: number;
  previewItems: XBookmark[];
}

/** Match a bookmark to one of the projects in yihuimind.config.ts, else the workspace itself. */
function inferProject(text: string): string {
  const lower = text.toLowerCase();
  const match = yihuimindConfig.timeline.projects.find((project) =>
    lower.includes(project.name.toLowerCase()),
  );
  return match?.name ?? yihuimindConfig.brand.name;
}

function useDateTime() {
  const locale = useLocale();
  return (value?: string | null) =>
    locale === 'en' ? formatDisplayDate(value, 'en') : formatChineseDateTime(value);
}

const BATCH_SIZE = 36;
const SEG_ITEM_CLS = 'h-7 px-2.5 text-xs sm:h-6 sm:text-xs';
const BADGE_CLS = 'h-4.5 px-1.5 text-[11px] sm:h-4.5 sm:text-[11px]';
const BTN_XS_CLS = 'text-xs sm:text-xs';

const STATUS_META: Record<
  BookmarkRun['status'],
  {
    label: [zh: string, en: string];
    variant: 'success' | 'info' | 'warning' | 'error' | 'secondary';
  }
> = {
  running: { label: ['同步中', 'Syncing'], variant: 'info' },
  stopped: { label: ['已暂停', 'Paused'], variant: 'warning' },
  error: { label: ['已中断', 'Interrupted'], variant: 'error' },
  boundary: { label: ['增量完成', 'Up to date'], variant: 'success' },
  complete: { label: ['已到末尾', 'Complete'], variant: 'success' },
};

function compareSavedOrder(a: XBookmark, b: XBookmark): number {
  if (a.sourceOrder && b.sourceOrder) {
    return (
      b.sourceOrder.length - a.sourceOrder.length || b.sourceOrder.localeCompare(a.sourceOrder)
    );
  }
  return b.savedAt.localeCompare(a.savedAt);
}

function comparePublishedOrder(a: XBookmark, b: XBookmark): number {
  const ta = a.publishedAt ? Date.parse(a.publishedAt) : 0;
  const tb = b.publishedAt ? Date.parse(b.publishedAt) : 0;
  if (tb !== ta) return tb - ta;
  return compareSavedOrder(a, b);
}

interface LightboxState {
  images: string[];
  index: number;
  author: string;
  handle: string;
  postUrl: string;
}

function BookmarkCard({
  item,
  showSavedAccount,
  onOpenLightbox,
}: {
  item: XBookmark;
  showSavedAccount: boolean;
  onOpenLightbox: (state: LightboxState) => void;
}) {
  const t = usePick();
  const dateTime = useDateTime();
  const [expanded, setExpanded] = React.useState(false);
  const [overflowing, setOverflowing] = React.useState(false);
  const [addedBoard, setAddedBoard] = React.useState(false);
  const [addedTimeline, setAddedTimeline] = React.useState(false);
  const [captureBusy, setCaptureBusy] = React.useState<'board' | 'timeline' | null>(null);
  const textRef = React.useRef<HTMLDivElement>(null);

  async function handleAddToBoard() {
    if (addedBoard || captureBusy) return;
    setCaptureBusy('board');
    try {
      const clean = (item.text || '')
        .replace(/https?:\/\/\S+/g, '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 48);
      const project = inferProject(item.text || '');
      const title = t(
        `【${project}】参考 @${item.handle}：${clean || '收藏灵感'}`,
        `[${project}] Ref @${item.handle}: ${clean || 'Saved idea'}`,
      );
      const res = await fetch('/api/mainline-board', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_mainline_task',
          input: {
            id: `xbm-${item.id}`,
            taskDate: getShanghaiTodayStr(),
            title,
            status: 'todo',
            expectedVersion: 0,
            idempotencyKey: `xbm-board-${item.id}`,
          },
        }),
      });
      if (res.ok || res.status === 409) {
        setAddedBoard(true);
      }
    } finally {
      setCaptureBusy(null);
    }
  }

  async function handleAddToTimeline() {
    if (addedTimeline || captureBusy) return;
    setCaptureBusy('timeline');
    try {
      const clean = (item.text || '')
        .replace(/https?:\/\/\S+/g, '')
        .replace(/\s+/g, ' ')
        .trim();
      const project = inferProject(clean);
      const now = new Date();
      const hhmm = new Intl.DateTimeFormat('en-GB', {
        timeZone: getWorkspaceTimezone(),
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(now);
      const res = await fetch('/api/timeline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: `xbm-tl-${item.id}`,
          date: getShanghaiTodayStr(now),
          time: hhmm,
          project,
          category: 'idea',
          title: t(
            `收藏 @${item.handle}：${(clean || 'X 灵感帖').slice(0, 44)}`,
            `Saved @${item.handle}: ${(clean || 'X post').slice(0, 44)}`,
          ),
          summary: clean.slice(0, 280),
          links: item.url ? [{ label: t('X 原帖', 'X post'), url: item.url }] : [],
          tags: ['X'],
        }),
      });
      if (res.ok || res.status === 409) {
        setAddedTimeline(true);
      }
    } finally {
      setCaptureBusy(null);
    }
  }

  React.useEffect(() => {
    const element = textRef.current;
    if (!element || expanded) return;
    const measure = () => setOverflowing(element.scrollHeight > element.clientHeight + 2);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [item.text, expanded]);

  const initialChar = Array.from(item.author || item.handle || 'X')[0] ?? 'X';
  const savedAccounts = item.savedByAccounts ?? [];
  const visibleImages = item.images.slice(0, 4);

  return (
    <Card
      render={<article />}
      data-bookmark-id={item.id}
      className="gap-3 rounded-2xl p-4 transition-colors hover:border-foreground/20"
    >
      {/* Author Row */}
      <header className="flex items-start justify-between gap-2">
        <a
          href={`https://x.com/${item.handle}`}
          target="_blank"
          rel="noopener noreferrer"
          className="group flex min-w-0 items-center gap-2.5"
        >
          <span
            aria-hidden="true"
            className="flex size-8 shrink-0 items-center justify-center rounded-full border border-border/80 bg-muted/70 text-xs font-semibold text-foreground"
          >
            {initialChar}
          </span>
          <span className="flex min-w-0 flex-col leading-tight">
            <strong className="truncate text-[13.5px] font-semibold text-foreground group-hover:underline">
              {item.author}
            </strong>
            <span className="truncate font-mono text-[11.5px] text-muted-foreground">
              @{item.handle}
            </span>
          </span>
        </a>

        <a
          href={item.url}
          target="_blank"
          rel="noopener noreferrer"
          title={t(`在 X 查看 ${item.author} 的原帖`, `View ${item.author}'s post on X`)}
          aria-label={t(`在 X 查看 ${item.author} 的原帖`, `View ${item.author}'s post on X`)}
          className="inline-flex size-7 shrink-0 items-center justify-center rounded-lg border border-transparent text-xs font-bold text-muted-foreground transition-colors hover:border-border hover:bg-accent/60 hover:text-foreground"
        >
          𝕏
        </a>
      </header>

      {/* Main Text */}
      <div className="flex flex-col gap-1.5">
        <div
          ref={textRef}
          className={cn(
            'wrap-anywhere whitespace-pre-wrap text-[13.5px] leading-relaxed text-foreground/95',
            !expanded && 'line-clamp-7',
          )}
        >
          {item.text ||
            (item.hasVideo ? t('视频收藏', 'Video bookmark') : t('图片收藏', 'Image bookmark'))}
        </div>

        {expanded || overflowing ? (
          <button
            type="button"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
            className="self-start text-xs font-medium text-muted-foreground underline decoration-border underline-offset-4 transition-colors hover:text-foreground"
          >
            {expanded ? t('收起正文', 'Show less') : t('展开全文', 'Show more')}
          </button>
        ) : null}

        {item.truncated ? (
          <p className="m-0 rounded-lg border border-dashed border-border/80 bg-muted/35 px-2.5 py-1.5 text-[11.5px] text-muted-foreground">
            {t(
              '仅获取到预览内容，全文请点右下角打开原帖。',
              'Preview only. Open the original post for the full text.',
            )}
          </p>
        ) : null}
      </div>

      {/* Quoted Tweet */}
      {item.quotedText ? (
        <div className="rounded-xl border border-border/80 bg-muted/30 p-2.5">
          <p className="m-0 mb-1 text-[11px] font-semibold text-muted-foreground">
            {t('引用帖', 'Quoted post')}
          </p>
          <p className="m-0 wrap-anywhere whitespace-pre-wrap line-clamp-5 text-xs leading-relaxed text-foreground/85">
            {item.quotedText}
          </p>
        </div>
      ) : null}

      {/* Images */}
      {visibleImages.length > 0 ? (
        <div
          className={cn(
            'grid gap-1.5 overflow-hidden rounded-xl',
            visibleImages.length === 1 ? 'grid-cols-1' : 'grid-cols-2',
          )}
        >
          {visibleImages.map((url, index) => (
            <button
              key={`${url}-${index}`}
              type="button"
              onClick={() =>
                onOpenLightbox({
                  images: item.images,
                  index,
                  author: item.author,
                  handle: item.handle,
                  postUrl: item.url,
                })
              }
              className={cn(
                'group relative overflow-hidden rounded-lg border border-border/70 bg-muted/40 outline-none focus-visible:ring-2 focus-visible:ring-ring',
                visibleImages.length === 1 ? 'max-h-72' : 'aspect-4/3',
              )}
            >
              <img
                src={url}
                alt={t(
                  `@${item.handle} 的收藏配图 ${index + 1}`,
                  `Image ${index + 1} from @${item.handle}`,
                )}
                loading="lazy"
                referrerPolicy="no-referrer"
                onError={(event) => {
                  const btn = event.currentTarget.parentElement;
                  if (btn) btn.style.display = 'none';
                }}
                className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.02]"
              />
              {index === 3 && item.images.length > 4 ? (
                <span className="absolute inset-0 flex items-center justify-center bg-black/45 font-mono text-sm font-semibold text-white">
                  +{item.images.length - 4}
                </span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}

      {/* Footer */}
      <footer className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-border/65 pt-2.5 text-[11.5px] text-muted-foreground">
        <div className="flex flex-wrap items-center gap-1.5">
          {item.hasVideo ? (
            <Badge
              size="sm"
              variant="secondary"
              className="h-4.5 gap-1 px-1.5 text-[10.5px] sm:h-4.5 sm:text-[10.5px]"
            >
              <FilmStripIcon className="size-3" />
              <span>{t('视频', 'Video')}</span>
            </Badge>
          ) : null}
          {showSavedAccount && savedAccounts.length > 0 ? (
            <Badge
              size="sm"
              variant="outline"
              className="h-4.5 px-1.5 font-mono text-[10.5px] sm:h-4.5 sm:text-[10.5px]"
            >
              @{savedAccounts[0]}
            </Badge>
          ) : null}
          <span className="tabular-nums">
            {item.publishedAt ? dateTime(item.publishedAt) : t('发布时间未知', 'Unknown date')}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={captureBusy !== null}
            onClick={() => void handleAddToBoard()}
            title={t('一键加入今日主线看板待办', "Add to today's board")}
            className={cn(
              'inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 font-medium text-[11px] transition-colors',
              addedBoard
                ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700'
                : 'border-border/80 bg-background text-muted-foreground hover:border-foreground/25 hover:text-foreground',
            )}
          >
            {addedBoard ? (
              <CheckIcon className="size-3" weight="bold" />
            ) : (
              <PlusIcon className="size-3" weight="bold" />
            )}
            <span>{addedBoard ? t('已入待办', 'Added') : t('待办', 'To-do')}</span>
          </button>

          <button
            type="button"
            disabled={captureBusy !== null}
            onClick={() => void handleAddToTimeline()}
            title={t('一键记入今日时间线灵感', "Save to today's timeline")}
            className={cn(
              'inline-flex items-center gap-0.5 rounded-md border px-1.5 py-0.5 font-medium text-[11px] transition-colors',
              addedTimeline
                ? 'border-blue-500/30 bg-blue-500/10 text-blue-700'
                : 'border-border/80 bg-background text-muted-foreground hover:border-foreground/25 hover:text-foreground',
            )}
          >
            {addedTimeline ? (
              <CheckIcon className="size-3" weight="bold" />
            ) : (
              <LightningIcon className="size-3" weight="fill" />
            )}
            <span>{addedTimeline ? t('已记灵感', 'Noted') : t('记灵感', 'Idea')}</span>
          </button>

          <a
            href={item.url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-foreground/80 transition-colors hover:text-foreground"
          >
            <span>{t('原帖', 'Post')}</span>
            <ArrowSquareOutIcon className="size-3" />
          </a>
        </div>
      </footer>
    </Card>
  );
}

function MasonryGrid({
  items,
  showSavedAccount,
  onOpenLightbox,
}: {
  items: XBookmark[];
  showSavedAccount: boolean;
  onOpenLightbox: (state: LightboxState) => void;
}) {
  const containerRef = React.useRef<HTMLDivElement>(null);

  React.useLayoutEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const cards = Array.from(container.children) as HTMLElement[];
    let frame = 0;

    const layout = () => {
      const containerWidth = container.clientWidth;
      if (!containerWidth) return;
      const columns =
        containerWidth >= 1420 ? 4 : containerWidth >= 1020 ? 3 : containerWidth >= 640 ? 2 : 1;
      const gap = 14;
      const colWidth = (containerWidth - gap * (columns - 1)) / columns;
      const bottoms = Array<number>(columns).fill(0);

      for (const card of cards) {
        card.style.position = 'absolute';
        card.style.width = `${colWidth}px`;
      }
      const heights = cards.map((card) => card.getBoundingClientRect().height);
      cards.forEach((card, index) => {
        const col = bottoms.indexOf(Math.min(...bottoms));
        card.style.left = `${col * (colWidth + gap)}px`;
        card.style.top = `${bottoms[col]}px`;
        bottoms[col] += heights[index] + gap;
      });
      container.style.height = `${Math.max(0, ...bottoms) - (cards.length ? gap : 0)}px`;
    };

    layout();
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(layout);
    });
    observer.observe(container);
    cards.forEach((card) => observer.observe(card));
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [items]);

  return (
    <div ref={containerRef} className="relative w-full">
      {items.map((item) => (
        <BookmarkCard
          key={item.id}
          item={item}
          showSavedAccount={showSavedAccount}
          onOpenLightbox={onOpenLightbox}
        />
      ))}
    </div>
  );
}

export function XBookmarksWorkspace({
  initialPreview,
  guideHref,
}: {
  initialPreview: XBookmarksInitialPreview;
  guideHref: string;
}) {
  const t = usePick();
  const dateTime = useDateTime();
  const [store, setStore] = React.useState<BookmarkStore | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [query, setQuery] = React.useState('');
  const [deferredQuery, setDeferredQuery] = React.useState('');
  const [selectedAccount, setSelectedAccount] = React.useState<string>('ALL');
  const [contentFilter, setContentFilter] = React.useState<ContentFilter>('all');
  const [sortMode, setSortMode] = React.useState<SortMode>('saved');
  const [visibleCount, setVisibleCount] = React.useState(BATCH_SIZE);

  const [runsOpen, setRunsOpen] = React.useState(false);
  const [lightbox, setLightbox] = React.useState<LightboxState | null>(null);
  const sentinelRef = React.useRef<HTMLDivElement>(null);

  // Debounce search across 4,000+ items so typing stays buttery smooth
  React.useEffect(() => {
    const timer = setTimeout(() => {
      setDeferredQuery(query);
      setVisibleCount(BATCH_SIZE);
    }, 150);
    return () => clearTimeout(timer);
  }, [query]);

  const loadStore = React.useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    try {
      const response = await fetch('/api/x-bookmarks', { cache: 'no-store' });
      const result = (await response.json()) as BookmarkStore & {
        error?: string;
      };
      if (!response.ok) {
        throw new Error(result.error || 'LOAD_FAILED');
      }
      setStore(result);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'LOAD_FAILED');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  React.useEffect(() => {
    void loadStore();
    const timer = setInterval(() => {
      if (document.visibilityState === 'visible') {
        void loadStore(true);
      }
    }, 20000);
    return () => clearInterval(timer);
  }, [loadStore]);

  const allItems = store?.items ?? initialPreview.previewItems;
  const totalCount = store?.items.length ?? initialPreview.total;
  const accounts = React.useMemo(() => {
    if (store?.accounts?.length) return store.accounts;
    if (store?.account) return [store.account];
    return initialPreview.accounts;
  }, [store, initialPreview.accounts]);
  const runs = store?.runs ?? initialPreview.runs;
  const lastRun = runs[0];
  const unavailable = store?.unavailable ?? [];
  const unavailableCount = store ? unavailable.length : initialPreview.unavailableCount;

  // Search-matched slice
  const searchMatched = React.useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter((item) =>
      `${item.text} ${item.author} ${item.handle} ${item.quotedText}`.toLowerCase().includes(q),
    );
  }, [allItems, deferredQuery]);

  // Account counts
  const accountCounts = React.useMemo(() => {
    const counts: Record<string, number> = {};
    for (const acc of accounts) counts[acc] = 0;
    for (const item of searchMatched) {
      const savedBy =
        item.savedByAccounts && item.savedByAccounts.length > 0
          ? item.savedByAccounts
          : store?.account
            ? [store.account]
            : [];
      for (const acc of savedBy) {
        counts[acc] = (counts[acc] ?? 0) + 1;
      }
    }
    return counts;
  }, [searchMatched, accounts, store?.account]);

  // Account-filtered slice (for content type counts)
  const accountMatched = React.useMemo(() => {
    if (selectedAccount === 'ALL') return searchMatched;
    return searchMatched.filter((item) => {
      const savedBy =
        item.savedByAccounts && item.savedByAccounts.length > 0
          ? item.savedByAccounts
          : store?.account
            ? [store.account]
            : [];
      return savedBy.includes(selectedAccount);
    });
  }, [searchMatched, selectedAccount, store?.account]);

  const typeCounts = React.useMemo(() => {
    let image = 0;
    let video = 0;
    let text = 0;
    let quote = 0;
    for (const item of accountMatched) {
      if (item.images.length > 0) image += 1;
      if (item.hasVideo) video += 1;
      if (item.images.length === 0 && !item.hasVideo) text += 1;
      if (item.quotedText) quote += 1;
    }
    return {
      all: accountMatched.length,
      image,
      video,
      text,
      quote,
    };
  }, [accountMatched]);

  const filteredItems = React.useMemo(() => {
    const list = accountMatched.filter((item) => {
      if (contentFilter === 'image') return item.images.length > 0;
      if (contentFilter === 'video') return item.hasVideo;
      if (contentFilter === 'text') return item.images.length === 0 && !item.hasVideo;
      if (contentFilter === 'quote') return Boolean(item.quotedText);
      return true;
    });
    return [...list].sort(sortMode === 'published' ? comparePublishedOrder : compareSavedOrder);
  }, [accountMatched, contentFilter, sortMode]);

  const hasMore = visibleCount < filteredItems.length;

  React.useEffect(() => {
    const sentinel = sentinelRef.current;
    if (!sentinel || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          observer.disconnect();
          setVisibleCount((prev) => prev + BATCH_SIZE);
        }
      },
      { rootMargin: '0px 0px 600px 0px' },
    );
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMore, visibleCount, deferredQuery, selectedAccount, contentFilter, sortMode]);

  function exportBackup() {
    if (!store) return;
    const blob = new Blob([JSON.stringify(store, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = 'yihuimind-x-bookmarks.json';
    link.click();
    URL.revokeObjectURL(url);
  }

  const hasFilters =
    deferredQuery.trim().length > 0 || selectedAccount !== 'ALL' || contentFilter !== 'all';

  return (
    <div className="flex flex-col gap-3.5 pt-3.5 pb-8">
      {/* Top Sticky Control Card */}
      <Card className="sticky top-2 z-20 gap-0 overflow-hidden rounded-2xl bg-card/96 backdrop-blur-md">
        {/* Tier 1: Title, Sort, Search, Actions */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 pr-1">
              <h1 className="m-0 text-sm font-bold tracking-tight text-foreground">
                {t('X 收藏', 'X Bookmarks')}
              </h1>
              <Badge variant="secondary" size="sm" className={cn(BADGE_CLS, 'font-mono')}>
                {hasFilters
                  ? `${filteredItems.length} / ${totalCount}`
                  : t(`${totalCount} 条`, `${totalCount}`)}
              </Badge>
              {!store && totalCount > initialPreview.previewItems.length ? (
                <span className="text-[11px] text-muted-foreground">
                  {t('正在载入完整索引…', 'Loading full index…')}
                </span>
              ) : null}
            </div>

            <SegmentedControl size="sm" aria-label={t('排序方式', 'Sort by')}>
              <SegmentedControlItem
                className={SEG_ITEM_CLS}
                data-checked={sortMode === 'saved' ? '' : undefined}
                onClick={() => {
                  setSortMode('saved');
                  setVisibleCount(BATCH_SIZE);
                }}
              >
                {t('按收藏顺序', 'Recently saved')}
              </SegmentedControlItem>
              <SegmentedControlItem
                className={SEG_ITEM_CLS}
                data-checked={sortMode === 'published' ? '' : undefined}
                onClick={() => {
                  setSortMode('published');
                  setVisibleCount(BATCH_SIZE);
                }}
              >
                {t('按发布时间', 'Recently posted')}
              </SegmentedControlItem>
            </SegmentedControl>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-52 sm:w-64">
              <MagnifyingGlassIcon
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                size="sm"
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={t('搜正文、作者、@handle 或引用…', 'Search text, author, @handle…')}
                aria-label={t('搜索 X 收藏', 'Search X bookmarks')}
                className="[&_input]:pl-7.5 [&_input]:pr-7 text-xs"
              />
              {query ? (
                <button
                  type="button"
                  aria-label={t('清除搜索', 'Clear search')}
                  onClick={() => {
                    setQuery('');
                    setDeferredQuery('');
                    setVisibleCount(BATCH_SIZE);
                  }}
                  className="absolute top-1/2 right-2 z-10 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <XIcon className="size-3" />
                </button>
              ) : null}
            </div>

            <Button
              size="xs"
              variant="outline"
              className="h-8 px-2.5 text-xs sm:h-7 sm:text-xs"
              onClick={() => setRunsOpen(true)}
            >
              <ClockCounterClockwiseIcon className="size-3.5" />
              <span>{t('同步记录', 'Sync log')}</span>
              {unavailableCount > 0 ? (
                <Badge
                  size="sm"
                  variant="warning"
                  className="ml-0.5 h-4 px-1 font-mono text-[10px] sm:h-4 sm:text-[10px]"
                >
                  {unavailableCount}
                </Badge>
              ) : null}
            </Button>

            <Button
              size="xs"
              variant="outline"
              className="h-8 px-2.5 text-xs sm:h-7 sm:text-xs"
              onClick={() => void loadStore()}
              loading={loading}
            >
              <ArrowClockwiseIcon className="size-3.5" />
              <span>{t('刷新', 'Refresh')}</span>
            </Button>

            <Button
              size="xs"
              variant="outline"
              className="h-8 px-2.5 text-xs sm:h-7 sm:text-xs"
              onClick={exportBackup}
              disabled={!store?.items.length}
            >
              <DownloadSimpleIcon className="size-3.5" />
              <span>{t('导出', 'Export')}</span>
            </Button>

            <Button
              size="xs"
              variant="ghost"
              className="h-8 px-2 text-xs text-muted-foreground hover:text-foreground sm:h-7 sm:text-xs"
              render={<Link href={guideHref} />}
            >
              <span>{t('插件说明', 'Extension guide')}</span>
              <ArrowSquareOutIcon className="size-3" />
            </Button>
          </div>
        </div>

        {/* Tier 2: Account & Content Type Filters + Sync Status */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-border/70 bg-muted/15 px-3.5 py-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
            {accounts.length > 0 ? (
              <>
                <div className="flex flex-wrap items-center gap-1">
                  <span className="mr-0.5 text-xs font-medium text-muted-foreground">
                    {t('账号', 'Account')}
                  </span>
                  <Button
                    size="xs"
                    className={BTN_XS_CLS}
                    variant={selectedAccount === 'ALL' ? 'default' : 'ghost'}
                    onClick={() => {
                      setSelectedAccount('ALL');
                      setVisibleCount(BATCH_SIZE);
                    }}
                  >
                    <span>{t('全部', 'All')}</span>
                    <span className="opacity-70">({searchMatched.length})</span>
                  </Button>
                  {accounts.map((acc) => {
                    const isActive = selectedAccount === acc;
                    return (
                      <Button
                        key={acc}
                        size="xs"
                        className={BTN_XS_CLS}
                        variant={isActive ? 'default' : 'ghost'}
                        onClick={() => {
                          setSelectedAccount(acc);
                          setVisibleCount(BATCH_SIZE);
                        }}
                      >
                        <span>@{acc}</span>
                        <span className="opacity-70">({accountCounts[acc] ?? 0})</span>
                      </Button>
                    );
                  })}
                </div>
                <Separator orientation="vertical" className="hidden h-3.5 sm:block" />
              </>
            ) : null}

            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-0.5 text-xs font-medium text-muted-foreground">
                {t('内容', 'Content')}
              </span>
              {(
                [
                  { id: 'all', label: t('全部', 'All'), count: typeCounts.all },
                  { id: 'image', label: t('含图片', 'Images'), count: typeCounts.image },
                  { id: 'video', label: t('含视频', 'Videos'), count: typeCounts.video },
                  { id: 'text', label: t('纯文字', 'Text only'), count: typeCounts.text },
                  { id: 'quote', label: t('有引用', 'Quotes'), count: typeCounts.quote },
                ] as const
              ).map((opt) => (
                <Button
                  key={opt.id}
                  size="xs"
                  className={BTN_XS_CLS}
                  variant={contentFilter === opt.id ? 'default' : 'ghost'}
                  onClick={() => {
                    setContentFilter(opt.id);
                    setVisibleCount(BATCH_SIZE);
                  }}
                >
                  <span>{opt.label}</span>
                  <span className="opacity-70">({opt.count})</span>
                </Button>
              ))}

              {hasFilters ? (
                <Button
                  size="xs"
                  variant="ghost"
                  className="text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    setQuery('');
                    setDeferredQuery('');
                    setSelectedAccount('ALL');
                    setContentFilter('all');
                    setVisibleCount(BATCH_SIZE);
                  }}
                >
                  {t('重置', 'Reset')}
                </Button>
              ) : null}
            </div>
          </div>

          {lastRun ? (
            <div className="flex items-center gap-1.5 text-[11.5px] text-muted-foreground">
              <Badge size="sm" variant={STATUS_META[lastRun.status].variant} className={BADGE_CLS}>
                {t(...STATUS_META[lastRun.status].label)}
              </Badge>
              <span className="tabular-nums">{dateTime(lastRun.updatedAt)}</span>
              {lastRun.added > 0 ? (
                <span className="font-mono text-foreground/80">+{lastRun.added}</span>
              ) : null}
            </div>
          ) : null}
        </div>
      </Card>

      {/* Error Banner */}
      {error ? (
        <Card className="flex-row items-center justify-between gap-3 rounded-xl border-destructive/30 bg-destructive/6 px-4 py-3 text-xs text-destructive">
          <div className="flex items-center gap-2">
            <WarningCircleIcon className="size-4 shrink-0" />
            <span>
              {error === 'LOAD_FAILED' ? t('读取 X 收藏失败', 'Failed to load X bookmarks') : error}
            </span>
          </div>
          <Button size="xs" variant="outline" onClick={() => void loadStore()}>
            {t('重试', 'Retry')}
          </Button>
        </Card>
      ) : null}

      {/* Main Content */}
      {totalCount === 0 ? (
        <Card className="p-6">
          <Empty className="py-12">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <BookmarkSimpleIcon />
              </EmptyMedia>
              <EmptyTitle className="text-base">
                {t('把值得留下的 X 内容收进自己的工作台', 'Keep the X posts worth keeping')}
              </EmptyTitle>
              <EmptyDescription className="text-xs">
                {t(
                  '在 X 的 Bookmarks 页面打开浏览器插件并点击「同步最新收藏」，所有帖子会按 ID 去重自动落库。',
                  'Open your X Bookmarks page, launch the browser extension and start a sync. Posts are saved locally and de-duplicated.',
                )}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button size="sm" variant="outline" render={<Link href={guideHref} />}>
                <span>{t('查看插件安装说明', 'Install the extension')}</span>
                <ArrowSquareOutIcon className="size-3.5" />
              </Button>
            </EmptyContent>
          </Empty>
        </Card>
      ) : filteredItems.length === 0 ? (
        <Card className="p-6">
          <Empty className="py-12">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <MagnifyingGlassIcon />
              </EmptyMedia>
              <EmptyTitle className="text-base">
                {t('没有找到匹配的收藏', 'No matching bookmarks')}
              </EmptyTitle>
              <EmptyDescription className="text-xs">
                {t(
                  '试试换一个关键词，或者点下面按钮清空当前筛选条件。',
                  'Try another keyword, or clear the current filters.',
                )}
              </EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button
                size="sm"
                variant="outline"
                onClick={() => {
                  setQuery('');
                  setDeferredQuery('');
                  setSelectedAccount('ALL');
                  setContentFilter('all');
                }}
              >
                {t('清空筛选', 'Clear filters')}
              </Button>
            </EmptyContent>
          </Empty>
        </Card>
      ) : (
        <>
          <MasonryGrid
            items={filteredItems.slice(0, visibleCount)}
            showSavedAccount={selectedAccount === 'ALL' && accounts.length > 1}
            onOpenLightbox={setLightbox}
          />

          {/* Pagination Footer */}
          <div
            ref={sentinelRef}
            className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-border/75 bg-card/70 px-4 py-3 text-xs text-muted-foreground"
          >
            <span role="status" aria-live="polite" className="tabular-nums">
              {t('已显示', 'Showing')} {Math.min(visibleCount, filteredItems.length)} /{' '}
              {filteredItems.length}
              {!store && totalCount > allItems.length
                ? t(`（完整 ${totalCount} 条加载中）`, ` (loading all ${totalCount})`)
                : ''}
            </span>
            {hasMore ? (
              <Button
                size="xs"
                variant="outline"
                onClick={() => setVisibleCount((prev) => prev + BATCH_SIZE)}
              >
                {t('再加载', 'Load')} {Math.min(BATCH_SIZE, filteredItems.length - visibleCount)}
                {t(' 条', ' more')}
              </Button>
            ) : (
              <span>
                {t(
                  '已展示当前筛选下的全部收藏 · 取消 X 收藏不会删除本地存档',
                  'All matching bookmarks shown · Removing one on X keeps the local copy',
                )}
              </span>
            )}
          </div>
        </>
      )}

      {/* Sync Runs & Unavailable Dialog */}
      <Dialog open={runsOpen} onOpenChange={setRunsOpen}>
        <DialogPopup className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="text-lg">
              {t('同步记录与状态', 'Sync log and status')}
            </DialogTitle>
            <DialogDescription>
              {t('已连接账号：', 'Accounts: ')}
              {accounts.map((a) => `@${a}`).join(' · ') || t('暂无', 'none')}
              {' · '}
              {t(`共 ${totalCount} 条本地收藏`, `${totalCount} saved locally`)}
            </DialogDescription>
          </DialogHeader>

          <DialogPanel className="flex flex-col gap-4">
            {unavailable.length > 0 ? (
              <div className="rounded-xl border border-amber-500/25 bg-amber-500/6 p-3.5">
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground">
                    {t('未返回正文的帖子', 'Posts X returned without content')} (
                    {unavailable.length})
                  </span>
                  <Badge size="sm" variant="warning" className={BADGE_CLS}>
                    {t('已留存原链接', 'Links kept')}
                  </Badge>
                </div>
                <div className="flex flex-col gap-1.5">
                  {unavailable.map((item) => (
                    <div key={item.id} className="flex items-center justify-between gap-2 text-xs">
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-mono text-foreground hover:underline"
                      >
                        <span>
                          {t('帖子', 'Post')} {item.id}
                        </span>
                        <ArrowSquareOutIcon className="size-3" />
                      </a>
                      <span className="truncate text-muted-foreground">{item.reason}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="flex flex-col gap-2">
              <h4 className="m-0 text-xs font-semibold text-muted-foreground">
                {t('最近同步记录', 'Recent syncs')} ({Math.min(runs.length, 15)})
              </h4>
              {runs.length === 0 ? (
                <p className="m-0 text-xs text-muted-foreground">
                  {t('暂无同步记录。', 'No syncs yet.')}
                </p>
              ) : (
                runs.slice(0, 15).map((run) => {
                  const meta = STATUS_META[run.status];
                  return (
                    <div
                      key={run.id}
                      className="flex flex-col gap-1 rounded-xl border border-border/80 bg-background/80 p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <Badge size="sm" variant={meta.variant} className={BADGE_CLS}>
                            {t(...meta.label)}
                          </Badge>
                          <span className="font-mono text-xs font-medium text-foreground">
                            @{run.account}
                          </span>
                          <span className="text-[11px] text-muted-foreground">
                            {run.mode === 'full'
                              ? t('全量扫描', 'Full scan')
                              : t('增量同步', 'Incremental')}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] tabular-nums text-muted-foreground">
                          {dateTime(run.updatedAt)}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                        <span>
                          {t('读取', 'Read')} {run.scanned}
                        </span>
                        <span className="font-medium text-foreground">
                          {t('新增', 'Added')} {run.added}
                        </span>
                        {run.message ? <span className="truncate">{run.message}</span> : null}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </DialogPanel>
        </DialogPopup>
      </Dialog>

      {/* Image Lightbox Dialog */}
      <Dialog
        open={Boolean(lightbox)}
        onOpenChange={(open) => {
          if (!open) setLightbox(null);
        }}
      >
        <DialogPopup className="max-w-4xl">
          {lightbox ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2 text-base">
                  <ImageIcon className="size-4 text-muted-foreground" />
                  <span>{lightbox.author}</span>
                  <span className="font-mono text-xs font-normal text-muted-foreground">
                    @{lightbox.handle}
                  </span>
                  {lightbox.images.length > 1 ? (
                    <Badge size="sm" variant="secondary" className={cn(BADGE_CLS, 'font-mono')}>
                      {lightbox.index + 1} / {lightbox.images.length}
                    </Badge>
                  ) : null}
                </DialogTitle>
              </DialogHeader>
              <DialogPanel className="flex flex-col items-center gap-3 pt-1">
                <div className="relative flex w-full items-center justify-center overflow-hidden rounded-xl border border-border/70 bg-muted/25 p-2">
                  <img
                    src={lightbox.images[lightbox.index]}
                    alt={t(`@${lightbox.handle} 收藏配图`, `Image from @${lightbox.handle}`)}
                    referrerPolicy="no-referrer"
                    className="max-h-[68vh] w-auto max-w-full rounded-lg object-contain"
                  />
                </div>
                <div className="flex w-full items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {lightbox.images.length > 1 ? (
                      <>
                        <Button
                          size="xs"
                          variant="outline"
                          disabled={lightbox.index === 0}
                          onClick={() =>
                            setLightbox((prev) =>
                              prev ? { ...prev, index: Math.max(0, prev.index - 1) } : null,
                            )
                          }
                        >
                          <CaretLeftIcon className="size-3.5" />
                          <span>{t('上一张', 'Previous')}</span>
                        </Button>
                        <Button
                          size="xs"
                          variant="outline"
                          disabled={lightbox.index >= lightbox.images.length - 1}
                          onClick={() =>
                            setLightbox((prev) =>
                              prev
                                ? {
                                    ...prev,
                                    index: Math.min(prev.images.length - 1, prev.index + 1),
                                  }
                                : null,
                            )
                          }
                        >
                          <span>{t('下一张', 'Next')}</span>
                          <CaretRightIcon className="size-3.5" />
                        </Button>
                      </>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      size="xs"
                      variant="outline"
                      render={
                        <a
                          href={lightbox.images[lightbox.index]}
                          target="_blank"
                          rel="noopener noreferrer"
                        />
                      }
                    >
                      <span>{t('打开原图', 'Open image')}</span>
                      <ArrowSquareOutIcon className="size-3" />
                    </Button>
                    <Button
                      size="xs"
                      variant="default"
                      render={
                        <a href={lightbox.postUrl} target="_blank" rel="noopener noreferrer" />
                      }
                    >
                      <span>{t('查看原帖', 'View post')}</span>
                      <ArrowSquareOutIcon className="size-3" />
                    </Button>
                  </div>
                </div>
              </DialogPanel>
            </>
          ) : null}
        </DialogPopup>
      </Dialog>
    </div>
  );
}
