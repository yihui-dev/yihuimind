'use client';

import {
  ArrowSquareOutIcon,
  CalendarBlankIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CheckIcon,
  FolderOpenIcon,
  ListBulletsIcon,
  SidebarSimpleIcon,
  XIcon,
} from '@phosphor-icons/react';
import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { formatChineseDate } from '@/lib/date-format';
import { yihuimindConfig } from '@/lib/config';
import type { MarketingScheduleDataset } from '@/lib/marketing-schedule';
import { cn } from '@/lib/utils';

import { PlatformIcon, SocialCard, StatusDot, TopicGroupCard, WaterfallCards } from './board-cards';
import {
  type BoardRecord,
  DEMO_RECORDS,
  FILTER_PLATFORMS,
  getAccountMeta,
  KANBAN_STATUSES,
  type NormalizedStatus,
} from './board-constants';
import {
  type BoardView,
  buildTopicGroups,
  type DayDisplayMode,
  type DayScope,
  formatShortChineseMonthDay,
  getMondayStr,
  getRecordTopicInfo,
  getShortLangTag,
  getStatusDotColor,
  getWeekdayCn,
  normalizeStatus,
  type ResolvedMediaItem,
  resolveLocalMediaItems,
  type RevealTarget,
  shiftDateStr,
  shiftMonthStr,
  toDateStr,
  toTimeStr,
} from './board-helpers';

const EXTERNAL_BOARD_URL = yihuimindConfig.marketing.externalBoardUrl;
const EXTERNAL_BOARD_LABEL = yihuimindConfig.marketing.externalBoardLabel ?? '打开外部排期表';
const SEG_ITEM_CLS = 'h-7 px-2 text-xs sm:h-6 sm:text-xs';
const BADGE_CLS = 'h-4.5 px-1.5 text-[11px] sm:h-4.5 sm:text-[11px]';
const BTN_XS_CLS = 'text-xs sm:text-xs';

function legacyCopy(text: string): boolean {
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

export function MarketingBoard({
  initialData,
  initialDateStr,
  localRevealAvailable,
}: {
  initialData?: MarketingScheduleDataset;
  initialDateStr?: string;
  localRevealAvailable?: boolean;
}) {
  const [canRevealLocal, setCanRevealLocal] = React.useState<boolean>(
    () => localRevealAvailable === true,
  );
  const [workspaceRecords, setWorkspaceRecords] = React.useState<BoardRecord[]>(
    () => (initialData?.records as BoardRecord[]) ?? [],
  );
  const [selectedSource, setSelectedSource] = React.useState<'workspace' | 'demo'>(() =>
    (initialData?.records?.length ?? 0) > 0 ? 'workspace' : 'demo',
  );
  const [currentView, setCurrentView] = React.useState<BoardView>('day');
  const [dayScope, setDayScopeState] = React.useState<DayScope>('day');
  const [dayDisplayMode, setDayDisplayModeState] = React.useState<DayDisplayMode>('grouped');
  const [onlyUnpublished, setOnlyUnpublished] = React.useState(false);
  const [topicSidebarCollapsed, setTopicSidebarCollapsed] = React.useState(false);

  const [selectedTopicKey, setSelectedTopicKey] = React.useState('ALL');
  const [selectedPlatform, setSelectedPlatform] = React.useState('ALL');
  const [selectedAccount, setSelectedAccount] = React.useState('ALL');
  const [selectedLang, setSelectedLang] = React.useState('ALL');
  const [selectedStatusFilter, setSelectedStatusFilter] = React.useState<'ALL' | NormalizedStatus>(
    'ALL',
  );
  const [selectedKanbanStatus, setSelectedKanbanStatus] = React.useState<'ALL' | NormalizedStatus>(
    'ALL',
  );
  const [selectedDateStr, setSelectedDateStr] = React.useState<string>(
    () => initialDateStr || toDateStr(new Date()),
  );

  const [cardActivePlatform, setCardActivePlatform] = React.useState<Record<string, string>>({});
  const [expandedCopyState, setExpandedCopyState] = React.useState<Record<string, boolean>>({});
  const [topicCollapsedState, setTopicCollapsedState] = React.useState<Record<string, boolean>>({});
  const [topicActiveVariant, setTopicActiveVariant] = React.useState<Record<string, number>>({});

  const [toastMsg, setToastMsg] = React.useState<string | null>(null);
  const toastTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const [lightbox, setLightbox] = React.useState<{
    open: boolean;
    title: string;
    items: ResolvedMediaItem[];
    index: number;
  }>({
    open: false,
    title: '',
    items: [],
    index: 0,
  });

  // Restore persisted UI preferences from localStorage
  React.useEffect(() => {
    try {
      if (localStorage.getItem('ym-social-day-scope') === 'after') {
        setDayScopeState('after');
      }
      if (localStorage.getItem('ym-social-day-display-mode') === 'cards') {
        setDayDisplayModeState('cards');
      }
      if (localStorage.getItem('ym-social-only-unpublished') === 'true') {
        setOnlyUnpublished(true);
      }
      if (localStorage.getItem('ym-social-topic-sidebar-collapsed') === 'true') {
        setTopicSidebarCollapsed(true);
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  // Probe local Finder capability when not supplied by Server Component
  React.useEffect(() => {
    if (typeof localRevealAvailable === 'boolean') {
      setCanRevealLocal(localRevealAvailable);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/workspace/capabilities', {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const data = (await res.json()) as {
          localApps?: boolean;
          localMedia?: boolean;
        };
        if (!cancelled) {
          setCanRevealLocal(data.localApps === true && data.localMedia === true);
        }
      } catch {
        if (!cancelled) setCanRevealLocal(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [localRevealAvailable]);

  // Refresh live schedule dataset on mount
  React.useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/marketing-schedule', {
          cache: 'no-store',
        });
        if (!res.ok) return;
        const json = (await res.json()) as MarketingScheduleDataset;
        if (!cancelled && json && Array.isArray(json.records)) {
          setWorkspaceRecords(json.records as BoardRecord[]);
          if (json.records.length > 0) {
            setSelectedSource('workspace');
          }
        }
      } catch {
        // Keep initial server dataset
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const showToast = React.useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => {
      setToastMsg(null);
    }, 1800);
  }, []);

  const handleCopy = React.useCallback(
    (text: string | undefined, label: string) => {
      if (!text) return;
      const done = () => showToast(label || '已复制');
      const fallback = () => (legacyCopy(text) ? done() : showToast('复制失败，请手动选择文本'));
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).then(done, fallback);
      } else {
        fallback();
      }
    },
    [showToast],
  );

  const handleRevealInFinder = React.useCallback(
    async (target: RevealTarget) => {
      if (!canRevealLocal || !target?.path) return;
      try {
        const res = await fetch('/api/local-media', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: 'reveal', path: target.path }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          fileName?: string;
          error?: string;
        };
        if (res.ok && data.ok) {
          showToast(`已在 Finder 打开${target.label}：${data.fileName || target.fileName}`);
        } else {
          showToast(data.error || '本机未找到该原文件');
        }
      } catch {
        showToast('无法调用本机 Finder');
      }
    },
    [canRevealLocal, showToast],
  );

  const openLightbox = React.useCallback(
    (title: string, items: ResolvedMediaItem[], startIndex = 0) => {
      if (!items.length) return;
      setLightbox({
        open: true,
        title: title || '图片预览',
        items,
        index: Math.max(0, Math.min(startIndex, items.length - 1)),
      });
    },
    [],
  );

  const closeLightbox = React.useCallback(() => {
    setLightbox((prev) => ({ ...prev, open: false }));
  }, []);

  const stepLightbox = React.useCallback((delta: number) => {
    setLightbox((prev) => {
      if (!prev.open || prev.items.length <= 1) return prev;
      const total = prev.items.length;
      return {
        ...prev,
        index: (prev.index + delta + total) % total,
      };
    });
  }, []);

  React.useEffect(() => {
    if (!lightbox.open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        closeLightbox();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepLightbox(-1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepLightbox(1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightbox.open, closeLightbox, stepLightbox]);

  const setDayScope = (scope: DayScope) => {
    setDayScopeState(scope);
    try {
      localStorage.setItem('ym-social-day-scope', scope);
    } catch {
      // Ignore
    }
  };

  const setDayDisplayMode = (mode: DayDisplayMode) => {
    setDayDisplayModeState(mode);
    try {
      localStorage.setItem('ym-social-day-display-mode', mode);
    } catch {
      // Ignore
    }
  };

  const handleToggleOnlyUnpublished = (checked: boolean) => {
    setOnlyUnpublished(checked);
    try {
      localStorage.setItem('ym-social-only-unpublished', checked ? 'true' : 'false');
    } catch {
      // Ignore
    }
    if (checked) {
      setSelectedStatusFilter((prev) => (prev === '发布完' ? 'ALL' : prev));
      setSelectedKanbanStatus((prev) => (prev === '发布完' ? 'ALL' : prev));
    }
  };

  const toggleTopicSidebar = (collapsed?: boolean) => {
    setTopicSidebarCollapsed((prev) => {
      const next = typeof collapsed === 'boolean' ? collapsed : !prev;
      try {
        localStorage.setItem('ym-social-topic-sidebar-collapsed', next ? 'true' : 'false');
      } catch {
        // Ignore
      }
      return next;
    });
  };

  const selectTopicFilter = (key: string) => {
    setSelectedTopicKey((prev) => (!key || key === 'ALL' || prev === key ? 'ALL' : key));
  };

  const switchSource = (mode: 'workspace' | 'demo') => {
    setSelectedSource(mode);
    setSelectedDateStr(toDateStr(new Date()));
  };

  const shiftDate = (days: number) => {
    setSelectedDateStr((prev) => shiftDateStr(prev, days));
  };

  const shiftMonth = (months: number) => {
    setSelectedDateStr((prev) => shiftMonthStr(prev, months));
  };

  const jumpToday = () => {
    setSelectedDateStr(toDateStr(new Date()));
  };

  const pickDate = (ds: string, goDay = false) => {
    setSelectedDateStr(ds);
    if (goDay) {
      setCurrentView('day');
    }
  };

  const rawRecords = selectedSource === 'workspace' ? workspaceRecords : DEMO_RECORDS;

  // View-scoped base records (Day = selected day, Week = Mon-Sun, Month = YYYY-MM, Kanban = all)
  const viewScopedBaseRecords = React.useMemo(() => {
    if (currentView === 'day') {
      return rawRecords.filter(
        (r) => r.scheduledAt && toDateStr(r.scheduledAt) === selectedDateStr,
      );
    }
    if (currentView === 'week') {
      const monStr = getMondayStr(selectedDateStr);
      const sunStr = shiftDateStr(monStr, 6);
      return rawRecords.filter((r) => {
        if (!r.scheduledAt) return false;
        const ds = toDateStr(r.scheduledAt);
        return ds >= monStr && ds <= sunStr;
      });
    }
    if (currentView === 'month') {
      const monthPrefix = selectedDateStr.slice(0, 7);
      return rawRecords.filter(
        (r) => r.scheduledAt && toDateStr(r.scheduledAt).startsWith(monthPrefix),
      );
    }
    return rawRecords;
  }, [rawRecords, currentView, selectedDateStr]);

  // Account filter options & auto-reset when excluded by platform
  const pfAccounts = React.useMemo(() => {
    const set = new Set<string>();
    rawRecords
      .filter((r) => selectedPlatform === 'ALL' || (r.platforms || []).includes(selectedPlatform))
      .forEach((r) => {
        if (r.account) set.add(r.account);
      });
    return set;
  }, [rawRecords, selectedPlatform]);

  const effectiveAccount =
    selectedAccount !== 'ALL' && !pfAccounts.has(selectedAccount) ? 'ALL' : selectedAccount;

  React.useEffect(() => {
    if (selectedAccount !== 'ALL' && !pfAccounts.has(selectedAccount)) {
      setSelectedAccount('ALL');
    }
  }, [selectedAccount, pfAccounts]);

  const matchesStatusFilter = React.useCallback(
    (r: BoardRecord) => {
      const st = normalizeStatus(r.status);
      if (onlyUnpublished && st === '发布完') return false;
      if (selectedStatusFilter !== 'ALL' && st !== selectedStatusFilter) {
        return false;
      }
      return true;
    },
    [onlyUnpublished, selectedStatusFilter],
  );

  // Language filter counts & options
  const { langOptions, langTotalCount, effectiveLang } = React.useMemo(() => {
    const scoped = viewScopedBaseRecords
      .filter((r) => selectedPlatform === 'ALL' || (r.platforms || []).includes(selectedPlatform))
      .filter((r) => effectiveAccount === 'ALL' || (r.account || '') === effectiveAccount)
      .filter(matchesStatusFilter);

    const counts = new Map<string, number>();
    scoped.forEach((r) => {
      const tag = getShortLangTag(r.language);
      if (tag) counts.set(tag, (counts.get(tag) || 0) + 1);
    });

    const baseLangs = [
      { id: '英', label: '英文' },
      { id: '繁', label: '繁中' },
      { id: '简', label: '简中' },
      { id: '粤', label: '粤语' },
      { id: '双语', label: '双语' },
    ].filter((item) => (counts.get(item.id) || 0) > 0 || selectedLang === item.id);

    const resolvedLang =
      selectedLang !== 'ALL' && !baseLangs.some((x) => x.id === selectedLang)
        ? 'ALL'
        : selectedLang;

    return {
      langOptions: baseLangs.map((item) => ({
        ...item,
        count: counts.get(item.id) || 0,
      })),
      langTotalCount: scoped.length,
      effectiveLang: resolvedLang,
    };
  }, [
    viewScopedBaseRecords,
    selectedPlatform,
    effectiveAccount,
    matchesStatusFilter,
    selectedLang,
  ]);

  const matchesLangFilter = React.useCallback(
    (r: BoardRecord) => {
      if (effectiveLang === 'ALL') return true;
      return getShortLangTag(r.language) === effectiveLang;
    },
    [effectiveLang],
  );

  // Account filter options with scoped counts
  const { visibleAccounts, accountTotalCount } = React.useMemo(() => {
    const scoped = viewScopedBaseRecords
      .filter((r) => selectedPlatform === 'ALL' || (r.platforms || []).includes(selectedPlatform))
      .filter(matchesLangFilter)
      .filter(matchesStatusFilter);

    const candidateAccounts = new Set<string>();
    scoped.forEach((r) => {
      if (r.account) candidateAccounts.add(r.account);
    });
    if (candidateAccounts.size === 0) {
      pfAccounts.forEach((acc) => candidateAccounts.add(acc));
    }

    const counts = new Map<string, number>();
    pfAccounts.forEach((acc) => counts.set(acc, 0));
    scoped.forEach((r) => {
      const acc = r.account || '';
      if (acc) counts.set(acc, (counts.get(acc) || 0) + 1);
    });

    const entries = [...counts.entries()].filter(
      ([acc, n]) => n > 0 || candidateAccounts.has(acc) || acc === effectiveAccount,
    );
    return {
      visibleAccounts: entries,
      accountTotalCount: scoped.length,
    };
  }, [
    viewScopedBaseRecords,
    selectedPlatform,
    matchesLangFilter,
    matchesStatusFilter,
    pfAccounts,
    effectiveAccount,
  ]);

  // Top status filter counts
  const statusCounts = React.useMemo(() => {
    const scoped = viewScopedBaseRecords
      .filter((r) => selectedPlatform === 'ALL' || (r.platforms || []).includes(selectedPlatform))
      .filter((r) => effectiveAccount === 'ALL' || (r.account || '') === effectiveAccount)
      .filter(matchesLangFilter);

    const counts: Record<NormalizedStatus, number> = {
      编写中: 0,
      待发布: 0,
      发布完: 0,
    };
    scoped.forEach((r) => {
      const k = normalizeStatus(r.status);
      counts[k] = (counts[k] || 0) + 1;
    });
    return {
      counts,
      total: scoped.length,
      unpubTotal: counts['编写中'] + counts['待发布'],
    };
  }, [viewScopedBaseRecords, selectedPlatform, effectiveAccount, matchesLangFilter]);

  // Main filtered records across the whole dataset
  const filteredRecords = React.useMemo(() => {
    return rawRecords
      .filter((r) => selectedPlatform === 'ALL' || (r.platforms || []).includes(selectedPlatform))
      .filter((r) => effectiveAccount === 'ALL' || (r.account || '') === effectiveAccount)
      .filter(matchesLangFilter)
      .filter(matchesStatusFilter)
      .sort((a, b) => (a.scheduledAt || 0) - (b.scheduledAt || 0));
  }, [rawRecords, selectedPlatform, effectiveAccount, matchesLangFilter, matchesStatusFilter]);

  // Week days for Day View strip & Week View columns
  const mondayStr = React.useMemo(() => getMondayStr(selectedDateStr), [selectedDateStr]);
  const sundayStr = React.useMemo(() => shiftDateStr(mondayStr, 6), [mondayStr]);

  const weekDays = React.useMemo(() => {
    return Array.from({ length: 7 }, (_, i) => {
      const ds = shiftDateStr(mondayStr, i);
      const dayRecords = filteredRecords.filter(
        (r) => r.scheduledAt && toDateStr(r.scheduledAt) === ds,
      );
      return {
        ds,
        weekday: getWeekdayCn(ds),
        shortDate: formatShortChineseMonthDay(ds),
        records: dayRecords,
        count: dayRecords.length,
      };
    });
  }, [mondayStr, filteredRecords]);

  // Day view groups & posts
  const dayPostsAll = React.useMemo(
    () =>
      filteredRecords.filter((r) => r.scheduledAt && toDateStr(r.scheduledAt) === selectedDateStr),
    [filteredRecords, selectedDateStr],
  );

  const allTopicGroups = React.useMemo(() => buildTopicGroups(dayPostsAll), [dayPostsAll]);

  const validTopicKeys = React.useMemo(
    () => new Set(allTopicGroups.map((g) => g.key)),
    [allTopicGroups],
  );

  const effectiveTopicKey =
    selectedTopicKey !== 'ALL' && !validTopicKeys.has(selectedTopicKey) ? 'ALL' : selectedTopicKey;

  const visibleTopicGroups = React.useMemo(
    () =>
      effectiveTopicKey === 'ALL'
        ? allTopicGroups
        : allTopicGroups.filter((g) => g.key === effectiveTopicKey),
    [allTopicGroups, effectiveTopicKey],
  );

  const visibleDayPosts = React.useMemo(
    () =>
      effectiveTopicKey === 'ALL'
        ? dayPostsAll
        : dayPostsAll.filter((r) => getRecordTopicInfo(r).key === effectiveTopicKey),
    [dayPostsAll, effectiveTopicKey],
  );

  const upcomingPosts = React.useMemo(
    () =>
      filteredRecords.filter((r) => r.scheduledAt && toDateStr(r.scheduledAt) > selectedDateStr),
    [filteredRecords, selectedDateStr],
  );

  // Month View calendar cells (42 days)
  const monthCalendar = React.useMemo(() => {
    const [year, month] = selectedDateStr.split('-').map(Number);
    const firstDayStr = `${year}-${pad2Month(month)}-01`;
    const startMonStr = getMondayStr(firstDayStr);
    const cells = Array.from({ length: 42 }, (_, i) => {
      const ds = shiftDateStr(startMonStr, i);
      const [, m, d] = ds.split('-').map(Number);
      const dayRecords = filteredRecords.filter(
        (r) => r.scheduledAt && toDateStr(r.scheduledAt) === ds,
      );
      return {
        ds,
        dayNum: d,
        inMonth: m === month,
        records: dayRecords,
      };
    });
    return { year, month, cells };
  }, [selectedDateStr, filteredRecords]);

  // Kanban View columns
  const kanbanData = React.useMemo(() => {
    const baseStatuses: NormalizedStatus[] = onlyUnpublished
      ? ['编写中', '待发布']
      : [...KANBAN_STATUSES];
    const counts: Record<string, number> = {};
    baseStatuses.forEach((st) => {
      counts[st] = filteredRecords.filter((r) => normalizeStatus(r.status) === st).length;
    });
    const visibleStatuses =
      selectedKanbanStatus !== 'ALL' && baseStatuses.includes(selectedKanbanStatus)
        ? [selectedKanbanStatus]
        : baseStatuses;
    return { baseStatuses, counts, visibleStatuses };
  }, [onlyUnpublished, filteredRecords, selectedKanbanStatus]);

  const toggleExpandCopy = React.useCallback((key: string) => {
    setExpandedCopyState((prev) => ({ ...prev, [key]: !prev[key] }));
  }, []);

  const switchCardPlatform = React.useCallback((recordId: string, pf: string) => {
    setCardActivePlatform((prev) => ({ ...prev, [recordId]: pf }));
  }, []);

  const selectTopicVariant = React.useCallback((groupKey: string, idx: number) => {
    setTopicActiveVariant((prev) => ({ ...prev, [groupKey]: idx }));
  }, []);

  const toggleTopicCollapse = React.useCallback((groupKey: string) => {
    setTopicCollapsedState((prev) => ({
      ...prev,
      [groupKey]: !prev[groupKey],
    }));
  }, []);

  return (
    <div className="flex flex-col gap-3 pt-3.5 pb-6">
      {/* Top Control Card */}
      <Card className="sticky top-2 z-20 gap-0 overflow-hidden rounded-2xl bg-card/96 backdrop-blur-md">
        {/* Tier 1: Views, Date Navigation, Status, Source, External Link */}
        <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl size="sm" aria-label="视图切换">
              {(
                [
                  { id: 'day', label: '日视图' },
                  { id: 'week', label: '周视图' },
                  { id: 'month', label: '月视图' },
                  { id: 'kanban', label: '看板' },
                ] as const
              ).map((v) => (
                <SegmentedControlItem
                  key={v.id}
                  className={SEG_ITEM_CLS}
                  data-checked={currentView === v.id ? '' : undefined}
                  onClick={() => setCurrentView(v.id)}
                >
                  {v.label}
                </SegmentedControlItem>
              ))}
            </SegmentedControl>

            <div className="inline-flex h-8 items-center gap-0.5 rounded-lg border border-input bg-background px-0.5 shadow-xs/5 sm:h-7">
              <Button
                size="icon-xs"
                variant="ghost"
                title="前一天"
                aria-label="前一天"
                onClick={() => shiftDate(-1)}
              >
                <CaretLeftIcon className="size-3.5" />
              </Button>
              <input
                type="date"
                aria-label="选择排期日期"
                value={selectedDateStr}
                onChange={(e) => {
                  if (e.target.value) setSelectedDateStr(e.target.value);
                }}
                className="h-6 cursor-pointer rounded px-1.5 font-mono text-xs font-medium text-foreground outline-none hover:bg-accent/50"
              />
              <Button
                size="icon-xs"
                variant="ghost"
                title="后一天"
                aria-label="后一天"
                onClick={() => shiftDate(1)}
              >
                <CaretRightIcon className="size-3.5" />
              </Button>
              <Separator orientation="vertical" className="mx-0.5 h-3.5" />
              <Button size="xs" variant="ghost" className={BTN_XS_CLS} onClick={jumpToday}>
                今天
              </Button>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* 只看未发布 Switch */}
            <label
              title="开启后仅显示「编写中」和「待发布」，隐藏「发布完」"
              className="inline-flex h-8 cursor-pointer select-none items-center gap-1.5 rounded-lg border border-input bg-background px-2.5 text-xs font-medium text-foreground shadow-xs/5 transition-colors hover:bg-accent/40 sm:h-7"
            >
              <Switch checked={onlyUnpublished} onCheckedChange={handleToggleOnlyUnpublished} />
              <span>只看未发布</span>
            </label>

            {/* Status Filter SegmentedControl */}
            <SegmentedControl size="sm" aria-label="发布状态筛选">
              <SegmentedControlItem
                className={SEG_ITEM_CLS}
                data-checked={selectedStatusFilter === 'ALL' ? '' : undefined}
                onClick={() => setSelectedStatusFilter('ALL')}
              >
                {onlyUnpublished
                  ? `未发布 (${statusCounts.unpubTotal})`
                  : `全部状态 (${statusCounts.total})`}
              </SegmentedControlItem>
              <SegmentedControlItem
                className={SEG_ITEM_CLS}
                data-checked={selectedStatusFilter === '编写中' ? '' : undefined}
                onClick={() => setSelectedStatusFilter('编写中')}
              >
                <StatusDot color="amber" />
                <span>编写中 ({statusCounts.counts['编写中']})</span>
              </SegmentedControlItem>
              <SegmentedControlItem
                className={SEG_ITEM_CLS}
                data-checked={selectedStatusFilter === '待发布' ? '' : undefined}
                onClick={() => setSelectedStatusFilter('待发布')}
              >
                <StatusDot color="blue" />
                <span>待发布 ({statusCounts.counts['待发布']})</span>
              </SegmentedControlItem>
              {!onlyUnpublished && (
                <SegmentedControlItem
                  className={SEG_ITEM_CLS}
                  data-checked={selectedStatusFilter === '发布完' ? '' : undefined}
                  onClick={() => setSelectedStatusFilter('发布完')}
                >
                  <StatusDot color="emerald" />
                  <span>已发布 ({statusCounts.counts['发布完']})</span>
                </SegmentedControlItem>
              )}
            </SegmentedControl>

            {/* Source Switcher */}
            <SegmentedControl size="sm" aria-label="数据源切换">
              <SegmentedControlItem
                className={SEG_ITEM_CLS}
                data-checked={selectedSource === 'workspace' ? '' : undefined}
                onClick={() => switchSource('workspace')}
              >
                <span>工作台排期</span>
                <Badge
                  size="sm"
                  variant={selectedSource === 'workspace' ? 'default' : 'secondary'}
                  className="ml-0.5 h-4 px-1 font-mono text-[11px] sm:h-4 sm:text-[11px]"
                >
                  {workspaceRecords.length}
                </Badge>
              </SegmentedControlItem>
              <SegmentedControlItem
                className={SEG_ITEM_CLS}
                data-checked={selectedSource === 'demo' ? '' : undefined}
                onClick={() => switchSource('demo')}
              >
                示例预览
              </SegmentedControlItem>
            </SegmentedControl>

            {EXTERNAL_BOARD_URL ? (
              <Button
                size="xs"
                variant="outline"
                className="h-8 px-2.5 text-xs sm:h-7 sm:text-xs"
                render={<a href={EXTERNAL_BOARD_URL} target="_blank" rel="noopener noreferrer" />}
              >
                <span>{EXTERNAL_BOARD_LABEL}</span>
                <ArrowSquareOutIcon className="size-3.5" />
              </Button>
            ) : null}
          </div>
        </div>

        {/* Tier 2: Account, Language & Platform Filters */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-border/70 bg-muted/15 px-3 py-1.5">
          {visibleAccounts.length > 0 && (
            <>
              <div className="flex flex-wrap items-center gap-1">
                <span className="mr-0.5 text-xs font-medium text-muted-foreground">账号</span>
                <Button
                  size="xs"
                  className={BTN_XS_CLS}
                  variant={effectiveAccount === 'ALL' ? 'default' : 'ghost'}
                  onClick={() => setSelectedAccount('ALL')}
                >
                  <span>全部</span>
                  <span className="opacity-70">({accountTotalCount})</span>
                </Button>
                {visibleAccounts.map(([acc, n]) => {
                  const meta = getAccountMeta(acc);
                  const shortLabel = acc.replace(/\s*[（(].*$/, '') || meta.handle || acc;
                  const isActive = acc === effectiveAccount;
                  return (
                    <Button
                      key={acc}
                      size="xs"
                      className={BTN_XS_CLS}
                      variant={isActive ? 'default' : 'ghost'}
                      onClick={() => setSelectedAccount(acc)}
                      title={acc}
                    >
                      <img
                        src={meta.avatar}
                        alt=""
                        className="size-3.5 shrink-0 rounded-full object-cover"
                      />
                      <span>{shortLabel}</span>
                      <span className="opacity-70">({n})</span>
                    </Button>
                  );
                })}
              </div>
              <Separator orientation="vertical" className="hidden h-3.5 sm:block" />
            </>
          )}

          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-0.5 text-xs font-medium text-muted-foreground">语言</span>
            <Button
              size="xs"
              className={BTN_XS_CLS}
              variant={effectiveLang === 'ALL' ? 'default' : 'ghost'}
              onClick={() => setSelectedLang('ALL')}
            >
              <span>全部</span>
              <span className="opacity-70">({langTotalCount})</span>
            </Button>
            {langOptions.map((item) => (
              <Button
                key={item.id}
                size="xs"
                className={BTN_XS_CLS}
                variant={effectiveLang === item.id ? 'default' : 'ghost'}
                onClick={() => setSelectedLang(item.id)}
              >
                <span>{item.label}</span>
                <span className="opacity-70">({item.count})</span>
              </Button>
            ))}
          </div>

          <Separator orientation="vertical" className="hidden h-3.5 sm:block" />

          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-0.5 text-xs font-medium text-muted-foreground">平台</span>
            {FILTER_PLATFORMS.map((pf) => {
              const isActive = selectedPlatform === pf.id;
              return (
                <Button
                  key={pf.id}
                  size="xs"
                  className={BTN_XS_CLS}
                  variant={isActive ? 'default' : 'ghost'}
                  onClick={() => setSelectedPlatform(pf.id)}
                >
                  {pf.svg ? <PlatformIcon name={pf.id} className="size-3.5" /> : null}
                  <span>{pf.label}</span>
                </Button>
              );
            })}
          </div>
        </div>
      </Card>

      {/* VIEW 1: DAY VIEW */}
      {currentView === 'day' && (
        <div className="flex flex-col gap-3">
          {/* 7-Day Week Strip */}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
            {weekDays.map((d) => {
              const isSelected = d.ds === selectedDateStr;
              return (
                <button
                  key={d.ds}
                  type="button"
                  onClick={() => pickDate(d.ds)}
                  className={cn(
                    'flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-3 py-1.5 text-left transition-all',
                    isSelected
                      ? 'border-foreground bg-card shadow-xs ring-1 ring-foreground/10'
                      : 'border-border/80 bg-card/80 hover:border-foreground/25 hover:bg-card',
                  )}
                >
                  <div className="flex min-w-0 flex-col">
                    <span className="text-xs font-semibold text-foreground">{d.weekday}</span>
                    <span className="text-[11px] text-muted-foreground">{d.shortDate}</span>
                  </div>
                  <Badge
                    size="sm"
                    variant={isSelected ? 'default' : d.count > 0 ? 'secondary' : 'outline'}
                    className={cn(BADGE_CLS, 'font-mono')}
                  >
                    {d.count}
                  </Badge>
                </button>
              );
            })}
          </div>

          <div
            className={cn(
              'grid items-start gap-3.5',
              dayScope === 'after' && 'xl:grid-cols-[minmax(0,1fr)_340px]',
            )}
          >
            {/* Day Main Section */}
            <Card className="gap-3.5 rounded-2xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border/70 pb-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  {topicSidebarCollapsed && (
                    <Button
                      size="xs"
                      className={BTN_XS_CLS}
                      variant="outline"
                      onClick={() => toggleTopicSidebar(false)}
                      title="展开左侧主体内容分类"
                    >
                      <SidebarSimpleIcon className="size-3.5" />
                      <span>主体分类</span>
                    </Button>
                  )}
                  <h2 className="m-0 text-[13px] font-semibold text-foreground">
                    {formatChineseDate(selectedDateStr)} {getWeekdayCn(selectedDateStr)}
                  </h2>
                  <Badge variant="secondary" size="sm" className={BADGE_CLS}>
                    {effectiveTopicKey === 'ALL'
                      ? `${allTopicGroups.length} 篇主体 · 共 ${visibleDayPosts.length} 条渠道排期`
                      : `已选 1 篇主体 · ${visibleDayPosts.length} 条渠道排期`}
                  </Badge>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <SegmentedControl size="sm" title="切换按主体内容分组聚合或单卡平铺">
                    <SegmentedControlItem
                      className={SEG_ITEM_CLS}
                      data-checked={dayDisplayMode === 'grouped' ? '' : undefined}
                      onClick={() => setDayDisplayMode('grouped')}
                    >
                      按主体聚合
                    </SegmentedControlItem>
                    <SegmentedControlItem
                      className={SEG_ITEM_CLS}
                      data-checked={dayDisplayMode === 'cards' ? '' : undefined}
                      onClick={() => setDayDisplayMode('cards')}
                    >
                      卡片平铺
                    </SegmentedControlItem>
                  </SegmentedControl>

                  <SegmentedControl size="sm">
                    <SegmentedControlItem
                      className={SEG_ITEM_CLS}
                      data-checked={dayScope === 'day' ? '' : undefined}
                      onClick={() => setDayScope('day')}
                    >
                      仅当天
                    </SegmentedControlItem>
                    <SegmentedControlItem
                      className={SEG_ITEM_CLS}
                      data-checked={dayScope === 'after' ? '' : undefined}
                      onClick={() => setDayScope('after')}
                    >
                      当天及之后
                    </SegmentedControlItem>
                  </SegmentedControl>
                </div>
              </div>

              <div
                className={cn(
                  'grid items-start gap-4',
                  !topicSidebarCollapsed && 'lg:grid-cols-[248px_minmax(0,1fr)]',
                )}
              >
                {/* Left Topic Directory Sidebar */}
                {!topicSidebarCollapsed && (
                  <aside
                    aria-label="主体内容分类"
                    className="flex flex-col gap-2 rounded-xl border border-border/80 bg-muted/20 p-2.5 lg:sticky lg:top-24 lg:max-h-[calc(100vh-140px)] lg:overflow-y-auto"
                  >
                    <div className="flex items-center justify-between px-1 py-0.5">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
                        <ListBulletsIcon className="size-3.5" />
                        当日主体目录
                      </span>
                      <Button
                        size="xs"
                        className={BTN_XS_CLS}
                        variant="ghost"
                        onClick={() => toggleTopicSidebar(true)}
                        title="收起侧栏"
                      >
                        收起
                      </Button>
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <button
                        type="button"
                        onClick={() => selectTopicFilter('ALL')}
                        className={cn(
                          'flex cursor-pointer flex-col gap-1 rounded-lg border px-2.5 py-2 text-left transition-colors',
                          effectiveTopicKey === 'ALL'
                            ? 'border-foreground/30 bg-background shadow-2xs'
                            : 'border-transparent hover:bg-background/80',
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-foreground">
                            全部主体内容
                          </span>
                          <Badge size="sm" variant="secondary" className={BADGE_CLS}>
                            {dayPostsAll.length} 条
                          </Badge>
                        </div>
                        <span className="text-[11px] text-muted-foreground">
                          共 {allTopicGroups.length} 篇主体 · 点击单项聚焦
                        </span>
                      </button>

                      {allTopicGroups.map((g) => {
                        const isTopicActive = effectiveTopicKey === g.key;
                        return (
                          <button
                            key={g.key}
                            type="button"
                            onClick={() => selectTopicFilter(g.key)}
                            title={g.label}
                            className={cn(
                              'flex cursor-pointer flex-col gap-1.5 rounded-lg border px-2.5 py-2 text-left transition-colors',
                              isTopicActive
                                ? 'border-foreground/30 bg-background shadow-2xs'
                                : 'border-transparent hover:bg-background/80',
                            )}
                          >
                            <div className="flex items-start justify-between gap-1.5">
                              <div className="flex min-w-0 items-start gap-1.5">
                                <span className="mt-0.5 shrink-0 rounded bg-muted px-1 py-0.5 font-mono text-[11px] font-semibold text-muted-foreground">
                                  {g.indexStr}
                                </span>
                                <span className="line-clamp-2 text-xs font-medium leading-snug text-foreground">
                                  {g.label}
                                </span>
                              </div>
                              <Badge
                                size="sm"
                                variant={isTopicActive ? 'default' : 'outline'}
                                className={cn(BADGE_CLS, 'shrink-0 font-mono')}
                              >
                                {g.count}
                              </Badge>
                            </div>

                            <div className="flex items-center justify-between gap-2 pl-5">
                              <div className="flex flex-wrap gap-1">
                                {g.langs.map((lg) => (
                                  <Badge
                                    key={lg}
                                    size="sm"
                                    variant="secondary"
                                    className={BADGE_CLS}
                                  >
                                    {lg}
                                  </Badge>
                                ))}
                              </div>
                              <div className="flex items-center gap-1.5 text-[11px] font-mono text-muted-foreground">
                                {g.counts['编写中'] > 0 && (
                                  <span
                                    title={`编写中 ${g.counts['编写中']} 条`}
                                    className="inline-flex items-center gap-1"
                                  >
                                    <StatusDot color="amber" />
                                    {g.counts['编写中']}
                                  </span>
                                )}
                                {g.counts['待发布'] > 0 && (
                                  <span
                                    title={`待发布 ${g.counts['待发布']} 条`}
                                    className="inline-flex items-center gap-1"
                                  >
                                    <StatusDot color="blue" />
                                    {g.counts['待发布']}
                                  </span>
                                )}
                                {g.counts['发布完'] > 0 && (
                                  <span
                                    title={`已发布 ${g.counts['发布完']} 条`}
                                    className="inline-flex items-center gap-1"
                                  >
                                    <StatusDot color="emerald" />
                                    {g.counts['发布完']}
                                  </span>
                                )}
                              </div>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </aside>
                )}

                {/* Right Day Feed */}
                <div className="min-w-0">
                  {visibleDayPosts.length === 0 ? (
                    <Empty className="rounded-xl border border-dashed py-12">
                      <EmptyHeader>
                        <EmptyMedia variant="icon">
                          <CalendarBlankIcon className="size-4.5" />
                        </EmptyMedia>
                        <EmptyTitle className="text-[13px]">当日暂无匹配排期</EmptyTitle>
                        <EmptyDescription className="text-xs">
                          可切换上方筛选条件，或点击上方周条中有数字的日期查看。
                        </EmptyDescription>
                      </EmptyHeader>
                    </Empty>
                  ) : dayDisplayMode === 'grouped' ? (
                    <div className="flex flex-col gap-3.5">
                      {visibleTopicGroups.map((g) => (
                        <TopicGroupCard
                          key={g.key}
                          group={g}
                          collapsed={Boolean(topicCollapsedState[g.key])}
                          activeVarIdx={topicActiveVariant[g.key] || 0}
                          expandedMap={expandedCopyState}
                          canRevealLocal={canRevealLocal}
                          onToggleCollapse={() => toggleTopicCollapse(g.key)}
                          onSelectVariant={selectTopicVariant}
                          onToggleExpand={toggleExpandCopy}
                          onCopy={handleCopy}
                          onOpenLightbox={openLightbox}
                          onRevealInFinder={handleRevealInFinder}
                        />
                      ))}
                    </div>
                  ) : (
                    <WaterfallCards
                      records={visibleDayPosts}
                      mode={dayScope === 'day' ? 'full' : 'split'}
                      currentView="day"
                      selectedPlatform={selectedPlatform}
                      cardActivePlatform={cardActivePlatform}
                      expandedMap={expandedCopyState}
                      canRevealLocal={canRevealLocal}
                      onSwitchCardPlatform={switchCardPlatform}
                      onToggleExpand={toggleExpandCopy}
                      onCopy={handleCopy}
                      onOpenLightbox={openLightbox}
                      onRevealInFinder={handleRevealInFinder}
                    />
                  )}
                </div>
              </div>
            </Card>

            {/* Upcoming Right Panel (when dayScope === 'after') */}
            {dayScope === 'after' && (
              <Card className="gap-3 rounded-2xl p-4">
                <div className="flex items-center justify-between border-b border-border/70 pb-2.5">
                  <h3 className="m-0 text-[13px] font-semibold text-foreground">接下来待发布</h3>
                  <Badge variant="secondary" size="sm" className={BADGE_CLS}>
                    {upcomingPosts.length} 条
                  </Badge>
                </div>

                {upcomingPosts.length === 0 ? (
                  <div className="py-8 text-center text-xs text-muted-foreground">
                    之后暂无待发布排期
                  </div>
                ) : (
                  <div className="flex max-h-[calc(100vh-220px)] flex-col gap-2 overflow-y-auto pr-0.5">
                    {upcomingPosts.map((r) => {
                      const ds = toDateStr(r.scheduledAt!);
                      const ts = toTimeStr(r.scheduledAt);
                      return (
                        <button
                          key={r.recordId}
                          type="button"
                          onClick={() => pickDate(ds)}
                          className="flex cursor-pointer flex-col gap-1.5 rounded-xl border border-border/80 bg-muted/15 p-2.5 text-left transition-colors hover:border-foreground/25 hover:bg-muted/30"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <Badge
                              variant="outline"
                              size="sm"
                              className={cn(BADGE_CLS, 'font-mono')}
                            >
                              {formatChineseDate(ds)} {getWeekdayCn(ds)} {ts}
                            </Badge>
                            <div className="flex items-center gap-1">
                              {(r.platforms || []).map((p) => (
                                <PlatformIcon key={p} name={p} className="size-3.5" />
                              ))}
                            </div>
                          </div>
                          <div className="line-clamp-1 text-xs font-semibold text-foreground">
                            {r.title}
                          </div>
                          <div className="line-clamp-2 text-xs leading-relaxed text-muted-foreground">
                            {r.bodyContent}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </Card>
            )}
          </div>
        </div>
      )}

      {/* VIEW 2: WEEK VIEW (Mon - Sun 7 Horizontal Columns) */}
      {currentView === 'week' && (
        <Card className="gap-3.5 rounded-2xl p-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border/70 pb-2.5">
            <div className="flex items-center gap-2">
              <h2 className="m-0 text-[13px] font-semibold text-foreground">
                {formatChineseDate(mondayStr)} – {formatChineseDate(sundayStr)}
              </h2>
              <Badge variant="secondary" size="sm" className={BADGE_CLS}>
                本周共 {weekDays.reduce((acc, d) => acc + d.count, 0)} 条
              </Badge>
            </div>
            <div className="flex items-center gap-1.5">
              <Button
                size="xs"
                className={BTN_XS_CLS}
                variant="outline"
                onClick={() => shiftDate(-7)}
              >
                <CaretLeftIcon className="size-3.5" />
                <span>上一周</span>
              </Button>
              <Button
                size="xs"
                className={BTN_XS_CLS}
                variant="outline"
                onClick={() => shiftDate(7)}
              >
                <span>下一周</span>
                <CaretRightIcon className="size-3.5" />
              </Button>
            </div>
          </div>

          <div className="overflow-x-auto pb-1">
            <div className="grid min-w-[1040px] grid-cols-7 gap-2.5">
              {weekDays.map((col) => {
                const isSelected = col.ds === selectedDateStr;
                return (
                  <div
                    key={col.ds}
                    className={cn(
                      'flex min-h-[420px] flex-col rounded-xl border bg-muted/15 transition-colors',
                      isSelected
                        ? 'border-foreground/40 ring-1 ring-foreground/10'
                        : 'border-border/80',
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => pickDate(col.ds)}
                      className="flex cursor-pointer items-center justify-between border-b border-border/70 bg-card/80 px-3 py-2 text-left rounded-t-xl hover:bg-card"
                    >
                      <div>
                        <div className="text-xs font-semibold text-foreground">{col.weekday}</div>
                        <div className="text-[11px] text-muted-foreground">{col.shortDate}</div>
                      </div>
                      <Badge
                        size="sm"
                        variant={col.count > 0 ? (isSelected ? 'default' : 'secondary') : 'outline'}
                        className={cn(BADGE_CLS, 'font-mono')}
                      >
                        {col.count}
                      </Badge>
                    </button>

                    <div className="flex flex-1 flex-col gap-2 p-2">
                      {col.records.length === 0 ? (
                        <div className="py-6 text-center text-xs text-muted-foreground">无排期</div>
                      ) : (
                        col.records.map((r) => {
                          const acc = getAccountMeta(r.account);
                          const mediaItems = resolveLocalMediaItems(r.localAssetPath);
                          const thumbUrl =
                            mediaItems.length > 0
                              ? mediaItems[0].type === 'video'
                                ? mediaItems[0].posterUrl
                                : mediaItems[0].streamUrl
                              : '';
                          return (
                            <button
                              key={r.recordId}
                              type="button"
                              onClick={() => pickDate(col.ds, true)}
                              className="flex cursor-pointer flex-col gap-2 rounded-xl border border-border/80 bg-card p-2.5 text-left shadow-2xs transition-colors hover:border-foreground/25"
                            >
                              <div className="flex items-center justify-between gap-1">
                                <Badge
                                  variant="outline"
                                  size="sm"
                                  className={cn(BADGE_CLS, 'font-mono')}
                                >
                                  {toTimeStr(r.scheduledAt)}
                                </Badge>
                                <div className="flex items-center gap-1">
                                  {(r.platforms || []).map((p) => (
                                    <PlatformIcon key={p} name={p} className="size-3" />
                                  ))}
                                </div>
                              </div>

                              <div className="flex items-center gap-1.5">
                                <img
                                  src={acc.avatar}
                                  alt=""
                                  className="size-4.5 shrink-0 rounded-full object-cover"
                                />
                                <span className="truncate text-xs font-semibold text-foreground">
                                  {acc.handle}
                                </span>
                              </div>

                              {thumbUrl && (
                                <img
                                  src={thumbUrl}
                                  loading="lazy"
                                  alt=""
                                  className="max-h-28 w-full rounded-lg border border-border object-cover bg-zinc-950"
                                />
                              )}

                              <div className="line-clamp-3 text-xs leading-relaxed text-foreground/90">
                                {r.bodyContent}
                              </div>

                              {r.commentContent && (
                                <div className="line-clamp-1 rounded bg-muted/50 px-1.5 py-1 text-[11px] text-muted-foreground">
                                  二楼：{r.commentContent}
                                </div>
                              )}
                            </button>
                          );
                        })
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </Card>
      )}

      {/* VIEW 3: MONTH VIEW */}
      {currentView === 'month' && (
        <div className="grid items-start gap-3.5 xl:grid-cols-[minmax(0,1.25fr)_minmax(380px,0.95fr)]">
          <Card className="gap-3.5 rounded-2xl p-4">
            <div className="flex items-center justify-between gap-2.5 border-b border-border/70 pb-2.5">
              <h2 className="m-0 text-[13px] font-semibold text-foreground">
                {monthCalendar.year}年{monthCalendar.month}月
              </h2>
              <div className="flex items-center gap-1.5">
                <Button
                  size="xs"
                  className={BTN_XS_CLS}
                  variant="outline"
                  onClick={() => shiftMonth(-1)}
                >
                  <CaretLeftIcon className="size-3.5" />
                  <span>上月</span>
                </Button>
                <Button
                  size="xs"
                  className={BTN_XS_CLS}
                  variant="outline"
                  onClick={() => shiftMonth(1)}
                >
                  <span>下月</span>
                  <CaretRightIcon className="size-3.5" />
                </Button>
              </div>
            </div>

            <div className="grid grid-cols-7 gap-1.5">
              {['周一', '周二', '周三', '周四', '周五', '周六', '周日'].map((w) => (
                <div
                  key={w}
                  className="py-1 text-center text-xs font-semibold text-muted-foreground"
                >
                  {w}
                </div>
              ))}

              {monthCalendar.cells.map((cell) => {
                const isSelected = cell.ds === selectedDateStr;
                return (
                  <button
                    key={cell.ds}
                    type="button"
                    onClick={() => pickDate(cell.ds)}
                    className={cn(
                      'flex min-h-[96px] cursor-pointer flex-col gap-1 rounded-xl border p-2 text-left transition-colors',
                      !cell.inMonth && 'opacity-45',
                      isSelected
                        ? 'border-foreground bg-card shadow-xs ring-1 ring-foreground/10'
                        : 'border-border/70 bg-muted/10 hover:border-foreground/25 hover:bg-card',
                    )}
                  >
                    <div className="flex w-full items-center justify-between gap-1">
                      <span className="font-mono text-xs font-semibold text-foreground">
                        {cell.dayNum}
                      </span>
                      {cell.records.length > 0 && (
                        <Badge
                          size="sm"
                          variant={isSelected ? 'default' : 'secondary'}
                          className={cn(BADGE_CLS, 'font-mono')}
                        >
                          {cell.records.length}条
                        </Badge>
                      )}
                    </div>

                    <div className="flex w-full flex-col gap-1 overflow-hidden">
                      {cell.records.slice(0, 3).map((r) => {
                        const firstPf = (r.platforms || [])[0] || 'Threads';
                        return (
                          <div
                            key={r.recordId}
                            className="flex items-center gap-1 truncate rounded bg-muted/60 px-1.5 py-0.5 text-[11px] text-foreground"
                          >
                            <PlatformIcon name={firstPf} className="size-2.5" />
                            <span className="truncate">
                              {toTimeStr(r.scheduledAt)} {r.title}
                            </span>
                          </div>
                        );
                      })}
                      {cell.records.length > 3 && (
                        <span className="px-1 text-[11px] text-muted-foreground">
                          +{cell.records.length - 3} 更多
                        </span>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </Card>

          <Card className="gap-3.5 rounded-2xl p-4">
            <div className="flex items-center justify-between gap-2 border-b border-border/70 pb-2.5">
              <h3 className="m-0 text-[13px] font-semibold text-foreground">
                {formatChineseDate(selectedDateStr)} {getWeekdayCn(selectedDateStr)}
              </h3>
              <Badge variant="secondary" size="sm" className={BADGE_CLS}>
                {dayPostsAll.length} 条排期
              </Badge>
            </div>

            {dayPostsAll.length === 0 ? (
              <Empty className="rounded-xl border border-dashed py-10">
                <EmptyHeader>
                  <EmptyTitle className="text-[13px]">当日无排期</EmptyTitle>
                  <EmptyDescription className="text-xs">
                    请点击左侧日历中有排期标记的日期查看详情。
                  </EmptyDescription>
                </EmptyHeader>
              </Empty>
            ) : (
              <WaterfallCards
                records={dayPostsAll}
                mode="split"
                currentView="month"
                selectedPlatform={selectedPlatform}
                cardActivePlatform={cardActivePlatform}
                expandedMap={expandedCopyState}
                canRevealLocal={canRevealLocal}
                onSwitchCardPlatform={switchCardPlatform}
                onToggleExpand={toggleExpandCopy}
                onCopy={handleCopy}
                onOpenLightbox={openLightbox}
                onRevealInFinder={handleRevealInFinder}
              />
            )}
          </Card>
        </div>
      )}

      {/* VIEW 4: KANBAN VIEW */}
      {currentView === 'kanban' && (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <SegmentedControl size="sm" aria-label="看板列筛选">
              <SegmentedControlItem
                className={SEG_ITEM_CLS}
                data-checked={selectedKanbanStatus === 'ALL' ? '' : undefined}
                onClick={() => setSelectedKanbanStatus('ALL')}
              >
                {onlyUnpublished ? '全部未发布' : '全部状态'} ({filteredRecords.length})
              </SegmentedControlItem>
              {kanbanData.baseStatuses.map((st) => (
                <SegmentedControlItem
                  key={st}
                  className={SEG_ITEM_CLS}
                  data-checked={selectedKanbanStatus === st ? '' : undefined}
                  onClick={() => setSelectedKanbanStatus(st)}
                >
                  <StatusDot color={getStatusDotColor(st)} />
                  <span>
                    {st === '发布完' ? '已发布' : st} ({kanbanData.counts[st]})
                  </span>
                </SegmentedControlItem>
              ))}
            </SegmentedControl>
          </div>

          <div
            className={cn(
              'grid items-start gap-3.5',
              kanbanData.visibleStatuses.length === 3 && 'xl:grid-cols-3',
              kanbanData.visibleStatuses.length === 2 && 'lg:grid-cols-2',
              kanbanData.visibleStatuses.length === 1 && 'grid-cols-1',
            )}
          >
            {kanbanData.visibleStatuses.map((st) => {
              const list = filteredRecords.filter((r) => normalizeStatus(r.status) === st);
              const singleStatusFocused = kanbanData.visibleStatuses.length === 1;
              return (
                <Card key={st} className="gap-3 rounded-2xl bg-muted/15 p-3.5">
                  <div className="flex items-center justify-between border-b border-border/70 pb-2.5">
                    <div className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
                      <StatusDot color={getStatusDotColor(st)} />
                      <span>{st === '发布完' ? '已发布' : st}</span>
                    </div>
                    <Badge
                      size="sm"
                      variant={list.length > 0 ? 'secondary' : 'outline'}
                      className={cn(BADGE_CLS, 'font-mono')}
                    >
                      {list.length}
                    </Badge>
                  </div>

                  {list.length === 0 ? (
                    <div className="py-8 text-center text-xs text-muted-foreground">暂无内容</div>
                  ) : singleStatusFocused ? (
                    <WaterfallCards
                      records={list}
                      mode="full"
                      currentView="kanban"
                      selectedPlatform={selectedPlatform}
                      cardActivePlatform={cardActivePlatform}
                      expandedMap={expandedCopyState}
                      canRevealLocal={canRevealLocal}
                      onSwitchCardPlatform={switchCardPlatform}
                      onToggleExpand={toggleExpandCopy}
                      onCopy={handleCopy}
                      onOpenLightbox={openLightbox}
                      onRevealInFinder={handleRevealInFinder}
                    />
                  ) : (
                    <div className="flex flex-col gap-3">
                      {list.map((rec) => (
                        <SocialCard
                          key={rec.recordId}
                          rec={rec}
                          currentView="kanban"
                          selectedPlatform={selectedPlatform}
                          activePlatformOverride={cardActivePlatform[rec.recordId]}
                          expandedMap={expandedCopyState}
                          canRevealLocal={canRevealLocal}
                          onSwitchCardPlatform={switchCardPlatform}
                          onToggleExpand={toggleExpandCopy}
                          onCopy={handleCopy}
                          onOpenLightbox={openLightbox}
                          onRevealInFinder={handleRevealInFinder}
                        />
                      ))}
                    </div>
                  )}
                </Card>
              );
            })}
          </div>
        </div>
      )}

      {/* Copy Toast */}
      {toastMsg && (
        <div
          role="status"
          className="fixed right-6 bottom-6 z-50 inline-flex items-center gap-2 rounded-xl border border-border bg-primary px-3.5 py-2 text-xs font-medium text-primary-foreground shadow-lg"
        >
          <CheckIcon className="size-3.5" />
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Lightbox Carousel Modal */}
      {lightbox.open && lightbox.items.length > 0 && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={(e) => {
            if (e.target === e.currentTarget) closeLightbox();
          }}
          className="fixed inset-0 z-50 flex flex-col justify-between bg-zinc-950/92 p-4 backdrop-blur-xs"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-2">
              <Badge variant="secondary" size="sm" className={cn(BADGE_CLS, 'font-mono')}>
                {lightbox.index + 1} / {lightbox.items.length}
              </Badge>
              <span className="truncate text-xs font-medium text-zinc-100">
                {lightbox.title} · {lightbox.items[lightbox.index]?.name || ''}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {canRevealLocal && lightbox.items[lightbox.index] && (
                <Button
                  size="xs"
                  className={BTN_XS_CLS}
                  variant="secondary"
                  onClick={() => {
                    const current = lightbox.items[lightbox.index];
                    if (current) {
                      void handleRevealInFinder({
                        path: current.path,
                        label: '素材原文件',
                        fileName: current.name,
                      });
                    }
                  }}
                >
                  <FolderOpenIcon className="size-3.5" />
                  <span>在 Finder 打开</span>
                </Button>
              )}
              <Button
                size="xs"
                className={BTN_XS_CLS}
                variant="secondary"
                render={
                  <a
                    href={lightbox.items[lightbox.index]?.streamUrl || '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                  />
                }
              >
                <span>新窗口打开原图</span>
                <ArrowSquareOutIcon className="size-3.5" />
              </Button>
              <Button size="xs" className={BTN_XS_CLS} variant="secondary" onClick={closeLightbox}>
                <XIcon className="size-3.5" />
                <span>关闭 (Esc)</span>
              </Button>
            </div>
          </div>

          <div
            onClick={(e) => {
              if (e.target === e.currentTarget) closeLightbox();
            }}
            className="relative flex min-h-0 flex-1 items-center justify-center py-4"
          >
            {lightbox.items.length > 1 && (
              <Button
                size="icon"
                variant="secondary"
                onClick={() => stepLightbox(-1)}
                title="上一张 (←)"
                className="absolute left-2 z-10 rounded-full"
              >
                <CaretLeftIcon className="size-4.5" />
              </Button>
            )}

            <img
              src={lightbox.items[lightbox.index]?.streamUrl || ''}
              alt={lightbox.items[lightbox.index]?.name || ''}
              className="max-h-full max-w-full rounded-xl object-contain shadow-2xl"
            />

            {lightbox.items.length > 1 && (
              <Button
                size="icon"
                variant="secondary"
                onClick={() => stepLightbox(1)}
                title="下一张 (→)"
                className="absolute right-2 z-10 rounded-full"
              >
                <CaretRightIcon className="size-4.5" />
              </Button>
            )}
          </div>

          {lightbox.items.length > 1 ? (
            <div className="flex items-center justify-center gap-2 overflow-x-auto py-1">
              {lightbox.items.map((item, i) => (
                <button
                  key={`${item.streamUrl}-${i}`}
                  type="button"
                  onClick={() => setLightbox((prev) => ({ ...prev, index: i }))}
                  title={`第 ${i + 1} 张：${item.name}`}
                  className={cn(
                    'size-14 shrink-0 cursor-pointer overflow-hidden rounded-lg border-2 transition-opacity',
                    i === lightbox.index
                      ? 'border-white opacity-100'
                      : 'border-transparent opacity-55 hover:opacity-85',
                  )}
                >
                  <img src={item.streamUrl} alt={item.name} className="size-full object-cover" />
                </button>
              ))}
            </div>
          ) : (
            <div />
          )}
        </div>
      )}
    </div>
  );
}

function pad2Month(n: number): string {
  return String(n).padStart(2, '0');
}
