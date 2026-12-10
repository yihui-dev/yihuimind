'use client';

import {
  ArrowSquareOutIcon,
  CalendarBlankIcon,
  CaretLeftIcon,
  CaretRightIcon,
  ClockIcon,
  ListBulletsIcon,
  MagnifyingGlassIcon,
  PlusIcon,
  TrashIcon,
  XIcon,
} from '@phosphor-icons/react';
import * as React from 'react';

import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Card,
  CardFrame,
  CardFrameAction,
  CardFrameDescription,
  CardFrameFooter,
  CardFrameHeader,
  CardFrameTitle,
} from '@/components/ui/card';
import {
  Dialog,
  DialogClose,
  DialogDescription,
  DialogFooter,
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
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Separator } from '@/components/ui/separator';
import { usePick } from '@/components/locale-provider';
import { formatChineseDate } from '@/lib/date-format';
import {
  buildMonthCalendarCells,
  formatChineseMonth,
  formatEntryTimeLabel,
  getCategoryMeta,
  getMonthKey,
  getProjectMeta,
  getShanghaiNowTimeStr,
  getWeekdayCn,
  shiftDateStr,
  shiftMonthKey,
  sortDayEntries,
  TIMELINE_CATEGORIES,
  TIMELINE_PROJECTS,
  type TimelineCategory,
  type TimelineEntry,
} from '@/lib/timeline-types';
import { cn } from '@/lib/utils';

type TimelineView = 'calendar' | 'feed';

const WEEKDAYS_MON_FIRST = ['一', '二', '三', '四', '五', '六', '日'] as const;
const SEG_ITEM_CLS = 'h-7 px-2.5 text-xs sm:h-6 sm:text-xs';
const BADGE_CLS = 'h-4.5 px-1.5 text-[11px] sm:h-4.5 sm:text-[11px]';
const BTN_XS_CLS = 'text-xs sm:text-xs';
const CUSTOM_PROJECT_VALUE = '__custom__';

interface AddFormState {
  date: string;
  time: string;
  endTime: string;
  allDay: boolean;
  projectChoice: string;
  customProject: string;
  category: TimelineCategory;
  title: string;
  summary: string;
  linkLabel: string;
  linkUrl: string;
}

function createInitialForm(dateStr: string): AddFormState {
  return {
    date: dateStr,
    time: getShanghaiNowTimeStr(),
    endTime: '',
    allDay: false,
    projectChoice: TIMELINE_PROJECTS[0]?.name ?? 'YihuiMind',
    customProject: '',
    category: 'milestone',
    title: '',
    summary: '',
    linkLabel: '',
    linkUrl: '',
  };
}

function TimelineEntryRow({
  entry,
  isLast,
  onRequestDelete,
}: {
  entry: TimelineEntry;
  isLast: boolean;
  onRequestDelete: (entry: TimelineEntry) => void;
}) {
  const projectMeta = getProjectMeta(entry.project);
  const categoryMeta = getCategoryMeta(entry.category);

  return (
    <div className="group relative flex gap-3">
      {/* Left time column */}
      <div className="w-13 shrink-0 pt-3 text-right">
        {entry.time ? (
          <div className="flex flex-col items-end leading-tight">
            <span className="font-mono text-xs font-semibold tabular-nums text-foreground">
              {entry.time}
            </span>
            {entry.endTime && entry.endTime !== entry.time ? (
              <span className="mt-0.5 font-mono text-[10.5px] tabular-nums text-muted-foreground">
                {entry.endTime}
              </span>
            ) : null}
          </div>
        ) : (
          <span className="inline-flex rounded bg-muted px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground">
            全天
          </span>
        )}
      </div>

      {/* Rail & dot */}
      <div className="relative flex w-3.5 shrink-0 flex-col items-center">
        <span
          aria-hidden="true"
          className={cn(
            'relative z-10 mt-3.5 size-2.5 shrink-0 rounded-full ring-4 ring-card',
            projectMeta.dotClass,
          )}
        />
        {!isLast ? <span aria-hidden="true" className="mt-1 w-px flex-1 bg-border/80" /> : null}
      </div>

      {/* Entry card */}
      <div className={cn('min-w-0 flex-1', !isLast && 'pb-3')}>
        <div className="rounded-xl border border-border/80 bg-background/80 p-3.5 transition-colors hover:border-foreground/20 hover:bg-card">
          <div className="flex items-start justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className={cn(
                  'inline-flex h-4.5 items-center gap-1.5 rounded-sm px-1.5 text-[11px] font-medium',
                  projectMeta.chipBgClass,
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn('size-1.5 rounded-full', projectMeta.dotClass)}
                />
                <span>{entry.project}</span>
              </span>
              <Badge size="sm" variant={categoryMeta.badgeVariant} className={BADGE_CLS}>
                {categoryMeta.label}
              </Badge>
            </div>

            <Button
              size="icon-xs"
              variant="ghost"
              title="删除这条记录"
              aria-label={`删除 ${entry.title}`}
              className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 text-muted-foreground hover:text-destructive"
              onClick={() => onRequestDelete(entry)}
            >
              <TrashIcon className="size-3.5" />
            </Button>
          </div>

          <h4 className="mt-2 text-sm font-semibold leading-snug text-foreground">{entry.title}</h4>

          {entry.summary ? (
            <p className="mt-1.5 text-[13px] leading-relaxed text-muted-foreground">
              {entry.summary}
            </p>
          ) : null}

          {entry.links && entry.links.length > 0 ? (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {entry.links.map((link) => (
                <a
                  key={`${link.label}-${link.url}`}
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 rounded-md border border-border/80 bg-card px-2 py-0.5 text-[11.5px] font-medium text-foreground/85 transition-colors hover:border-foreground/30 hover:bg-accent/50 hover:text-foreground"
                >
                  <span>{link.label}</span>
                  <ArrowSquareOutIcon className="size-3 opacity-70" />
                </a>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export function TimelineWorkspace({
  initialEntries,
  initialDateStr,
  todayStr,
}: {
  initialEntries: TimelineEntry[];
  initialDateStr: string;
  todayStr: string;
}) {
  const t = usePick();
  const [entries, setEntries] = React.useState<TimelineEntry[]>(initialEntries);
  const [view, setView] = React.useState<TimelineView>('calendar');
  const [selectedDateStr, setSelectedDateStr] = React.useState<string>(initialDateStr);
  const [activeMonthKey, setActiveMonthKey] = React.useState<string>(() =>
    getMonthKey(initialDateStr),
  );
  const [selectedProject, setSelectedProject] = React.useState<string>('ALL');
  const [selectedCategory, setSelectedCategory] = React.useState<TimelineCategory | 'ALL'>('ALL');
  const [searchQuery, setSearchQuery] = React.useState('');

  // Add entry dialog
  const [addOpen, setAddOpen] = React.useState(false);
  const [form, setForm] = React.useState<AddFormState>(() => createInitialForm(initialDateStr));
  const [submitting, setSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);

  // Delete confirmation dialog
  const [deleteTarget, setDeleteTarget] = React.useState<TimelineEntry | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  // Sync ?date=YYYY-MM-DD in URL without hard navigation
  const selectDate = React.useCallback((nextDate: string) => {
    setSelectedDateStr(nextDate);
    setActiveMonthKey(getMonthKey(nextDate));
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      url.searchParams.set('date', nextDate);
      window.history.replaceState(null, '', url.toString());
    }
  }, []);

  const jumpToday = React.useCallback(() => {
    selectDate(todayStr);
  }, [selectDate, todayStr]);

  const openAddDialog = React.useCallback(
    (prefillDate?: string) => {
      const targetDate = prefillDate ?? selectedDateStr;
      setForm(createInitialForm(targetDate));
      setFormError(null);
      setAddOpen(true);
    },
    [selectedDateStr],
  );

  // Search-filtered entries (used to compute project/category counts accurately)
  const searchMatchedEntries = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter((item) => {
      const haystack = [
        item.title,
        item.summary ?? '',
        item.project,
        getCategoryMeta(item.category).label,
        ...(item.tags ?? []),
        ...(item.links?.map((l) => l.label) ?? []),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [entries, searchQuery]);

  // Project counts across search-matched entries
  const projectOptions = React.useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of searchMatchedEntries) {
      counts.set(item.project, (counts.get(item.project) ?? 0) + 1);
    }
    const presetOrder = TIMELINE_PROJECTS.map((p) => p.name);
    const names = Array.from(counts.keys()).sort((a, b) => {
      const ia = presetOrder.indexOf(a);
      const ib = presetOrder.indexOf(b);
      if (ia !== -1 && ib !== -1) return ia - ib;
      if (ia !== -1) return -1;
      if (ib !== -1) return 1;
      return (counts.get(b) ?? 0) - (counts.get(a) ?? 0);
    });
    return names.map((name) => ({ name, count: counts.get(name) ?? 0 }));
  }, [searchMatchedEntries]);

  // Final filtered entries
  const filteredEntries = React.useMemo(() => {
    return searchMatchedEntries.filter((item) => {
      if (selectedProject !== 'ALL' && item.project !== selectedProject) {
        return false;
      }
      if (selectedCategory !== 'ALL' && item.category !== selectedCategory) {
        return false;
      }
      return true;
    });
  }, [searchMatchedEntries, selectedProject, selectedCategory]);

  // Map dateStr -> sorted entries
  const entriesByDate = React.useMemo(() => {
    const grouped = new Map<string, TimelineEntry[]>();
    for (const entry of filteredEntries) {
      const list = grouped.get(entry.date);
      if (list) list.push(entry);
      else grouped.set(entry.date, [entry]);
    }
    for (const [dateKey, list] of grouped) {
      grouped.set(dateKey, sortDayEntries(list));
    }
    return grouped;
  }, [filteredEntries]);

  // Calendar grid for activeMonthKey
  const monthCells = React.useMemo(() => buildMonthCalendarCells(activeMonthKey), [activeMonthKey]);

  // Month stats & active projects legend
  const monthStats = React.useMemo(() => {
    const inMonthEntries = filteredEntries.filter(
      (item) => getMonthKey(item.date) === activeMonthKey,
    );
    const activeDays = new Set(inMonthEntries.map((item) => item.date)).size;
    const activeProjects = Array.from(new Set(inMonthEntries.map((item) => item.project)));
    return {
      total: inMonthEntries.length,
      activeDays,
      activeProjects,
    };
  }, [filteredEntries, activeMonthKey]);

  // Selected day timeline items
  const selectedDayEntries = React.useMemo(
    () => entriesByDate.get(selectedDateStr) ?? [],
    [entriesByDate, selectedDateStr],
  );

  // Feed view: reverse chronological date groups
  const feedDateGroups = React.useMemo(() => {
    const dates = Array.from(entriesByDate.keys()).sort((a, b) => b.localeCompare(a));
    return dates.map((dateStr) => ({
      dateStr,
      items: entriesByDate.get(dateStr) ?? [],
    }));
  }, [entriesByDate]);

  // Active categories present in current search+project slice
  const activeCategories = React.useMemo(() => {
    const base =
      selectedProject === 'ALL'
        ? searchMatchedEntries
        : searchMatchedEntries.filter((e) => e.project === selectedProject);
    const counts = new Map<TimelineCategory, number>();
    for (const item of base) {
      counts.set(item.category, (counts.get(item.category) ?? 0) + 1);
    }
    return TIMELINE_CATEGORIES.filter((c) => (counts.get(c.id) ?? 0) > 0).map((c) => ({
      ...c,
      count: counts.get(c.id) ?? 0,
    }));
  }, [searchMatchedEntries, selectedProject]);

  async function handleSubmitAdd(e: React.FormEvent) {
    e.preventDefault();
    setFormError(null);

    const project =
      form.projectChoice === CUSTOM_PROJECT_VALUE ? form.customProject.trim() : form.projectChoice;
    const title = form.title.trim();

    if (!project) {
      setFormError('请选择或填写所属项目。');
      return;
    }
    if (!title) {
      setFormError('请填写这条时间线的标题。');
      return;
    }

    const links =
      form.linkUrl.trim().length > 0
        ? [
            {
              label: form.linkLabel.trim() || '参考链接',
              url: form.linkUrl.trim(),
            },
          ]
        : [];

    setSubmitting(true);
    try {
      const response = await fetch('/api/timeline', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: form.date,
          time: form.allDay ? null : form.time || null,
          endTime: form.allDay ? undefined : form.endTime || undefined,
          project,
          category: form.category,
          title,
          summary: form.summary.trim() || undefined,
          links,
        }),
      });
      const data = (await response.json()) as {
        entry?: TimelineEntry;
        store?: { entries: TimelineEntry[] };
        error?: { message?: string };
      };
      if (!response.ok || !data.store) {
        setFormError(data.error?.message ?? '保存失败，请稍后重试。');
        return;
      }

      setEntries(data.store.entries);
      setAddOpen(false);
      selectDate(form.date);
    } catch {
      setFormError('网络异常，未能保存记录。');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const response = await fetch(`/api/timeline?id=${encodeURIComponent(deleteTarget.id)}`, {
        method: 'DELETE',
      });
      const data = (await response.json()) as {
        store?: { entries: TimelineEntry[] };
      };
      if (response.ok && data.store) {
        setEntries(data.store.entries);
        setDeleteTarget(null);
      }
    } finally {
      setDeleting(false);
    }
  }

  const hasFilters =
    selectedProject !== 'ALL' || selectedCategory !== 'ALL' || searchQuery.trim().length > 0;

  return (
    <div className="flex flex-col gap-3.5 pt-3.5 pb-8">
      {/* Top Sticky Control Card */}
      <Card className="sticky top-2 z-20 gap-0 overflow-hidden rounded-2xl bg-card/96 backdrop-blur-md">
        {/* Tier 1: Title, View Switcher, Month Nav, Search & Quick Add */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 px-3.5 py-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="flex items-center gap-2 pr-1">
              <h1 className="m-0 text-sm font-bold tracking-tight text-foreground">
                {t('时间线', 'Timeline')}
              </h1>
              <Badge variant="secondary" size="sm" className={cn(BADGE_CLS, 'font-mono')}>
                {t(`${filteredEntries.length} 条`, `${filteredEntries.length}`)}
              </Badge>
            </div>

            <SegmentedControl size="sm" aria-label={t('时间线视图切换', 'Timeline view')}>
              <SegmentedControlItem
                className={SEG_ITEM_CLS}
                data-checked={view === 'calendar' ? '' : undefined}
                onClick={() => setView('calendar')}
              >
                <CalendarBlankIcon className="size-3.5" />
                <span>{t('日历视图', 'Calendar')}</span>
              </SegmentedControlItem>
              <SegmentedControlItem
                className={SEG_ITEM_CLS}
                data-checked={view === 'feed' ? '' : undefined}
                onClick={() => setView('feed')}
              >
                <ListBulletsIcon className="size-3.5" />
                <span>{t('时间流', 'Feed')}</span>
              </SegmentedControlItem>
            </SegmentedControl>

            {view === 'calendar' ? (
              <div className="inline-flex h-8 items-center gap-0.5 rounded-lg border border-input bg-background px-0.5 shadow-xs/5 sm:h-7">
                <Button
                  size="icon-xs"
                  variant="ghost"
                  title={t('上个月', 'Previous month')}
                  aria-label={t('上个月', 'Previous month')}
                  onClick={() => setActiveMonthKey((prev) => shiftMonthKey(prev, -1))}
                >
                  <CaretLeftIcon className="size-3.5" />
                </Button>
                <span className="min-w-22 px-1.5 text-center font-mono text-xs font-semibold text-foreground">
                  {formatChineseMonth(activeMonthKey)}
                </span>
                <Button
                  size="icon-xs"
                  variant="ghost"
                  title={t('下个月', 'Next month')}
                  aria-label={t('下个月', 'Next month')}
                  onClick={() => setActiveMonthKey((prev) => shiftMonthKey(prev, 1))}
                >
                  <CaretRightIcon className="size-3.5" />
                </Button>
                <Separator orientation="vertical" className="mx-0.5 h-3.5" />
                <Button size="xs" variant="ghost" className={BTN_XS_CLS} onClick={jumpToday}>
                  {t('今天', 'Today')}
                </Button>
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="relative w-44 sm:w-52">
              <MagnifyingGlassIcon
                aria-hidden="true"
                className="pointer-events-none absolute top-1/2 left-2.5 z-10 size-3.5 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                size="sm"
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={t('搜事件、项目或关键词...', 'Search entries, projects...')}
                aria-label={t('搜索时间线', 'Search timeline')}
                className="[&_input]:pl-7.5 [&_input]:pr-7 text-xs"
              />
              {searchQuery ? (
                <button
                  type="button"
                  aria-label={t('清除搜索', 'Clear search')}
                  onClick={() => setSearchQuery('')}
                  className="absolute top-1/2 right-2 z-10 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                >
                  <XIcon className="size-3" />
                </button>
              ) : null}
            </div>

            <Button
              size="xs"
              variant="default"
              className="h-8 px-2.5 text-xs sm:h-7 sm:text-xs"
              onClick={() => openAddDialog()}
            >
              <PlusIcon className="size-3.5" weight="bold" />
              <span>{t('记一条', 'Log Entry')}</span>
            </Button>
          </div>
        </div>

        {/* Tier 2: Project & Category Filters */}
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 border-t border-border/70 bg-muted/15 px-3.5 py-2">
          <div className="flex flex-wrap items-center gap-1">
            <span className="mr-1 text-xs font-medium text-muted-foreground">
              {t('项目', 'Project')}
            </span>
            <Button
              size="xs"
              className={BTN_XS_CLS}
              variant={selectedProject === 'ALL' ? 'default' : 'ghost'}
              onClick={() => setSelectedProject('ALL')}
            >
              <span>{t('全部', 'All')}</span>
              <span className="opacity-70">({searchMatchedEntries.length})</span>
            </Button>
            {projectOptions.map((item) => {
              const meta = getProjectMeta(item.name);
              const isActive = selectedProject === item.name;
              return (
                <Button
                  key={item.name}
                  size="xs"
                  className={BTN_XS_CLS}
                  variant={isActive ? 'default' : 'ghost'}
                  onClick={() => setSelectedProject(item.name)}
                >
                  <span
                    aria-hidden="true"
                    className={cn(
                      'size-2 shrink-0 rounded-full',
                      isActive ? 'bg-primary-foreground' : meta.dotClass,
                    )}
                  />
                  <span>{item.name}</span>
                  <span className="opacity-70">({item.count})</span>
                </Button>
              );
            })}
          </div>

          {activeCategories.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1">
              <span className="mr-1 text-xs font-medium text-muted-foreground">类型</span>
              <Button
                size="xs"
                className={BTN_XS_CLS}
                variant={selectedCategory === 'ALL' ? 'secondary' : 'ghost'}
                onClick={() => setSelectedCategory('ALL')}
              >
                全部
              </Button>
              {activeCategories.map((cat) => (
                <Button
                  key={cat.id}
                  size="xs"
                  className={BTN_XS_CLS}
                  variant={selectedCategory === cat.id ? 'secondary' : 'ghost'}
                  onClick={() => setSelectedCategory((prev) => (prev === cat.id ? 'ALL' : cat.id))}
                >
                  <span>{cat.label}</span>
                  <span className="opacity-65">({cat.count})</span>
                </Button>
              ))}
              {hasFilters ? (
                <Button
                  size="xs"
                  variant="ghost"
                  className="text-xs text-muted-foreground hover:text-foreground"
                  onClick={() => {
                    setSelectedProject('ALL');
                    setSelectedCategory('ALL');
                    setSearchQuery('');
                  }}
                >
                  重置
                </Button>
              ) : null}
            </div>
          ) : null}
        </div>
      </Card>

      {/* VIEW 1: CALENDAR + SELECTED DAY TIMELINE SPLIT */}
      {view === 'calendar' ? (
        <div className="grid items-start gap-3.5 xl:grid-cols-[minmax(0,1.28fr)_minmax(360px,0.92fr)]">
          {/* Left: Monthly Calendar */}
          <CardFrame>
            <CardFrameHeader className="py-3.5">
              <CardFrameTitle className="flex items-center gap-2 text-sm">
                <span>{formatChineseMonth(activeMonthKey)}</span>
                <Badge
                  variant="secondary"
                  size="sm"
                  className={cn(BADGE_CLS, 'font-mono font-normal')}
                >
                  {monthStats.total} 条 · {monthStats.activeDays} 天有记录
                </Badge>
              </CardFrameTitle>
              <CardFrameDescription className="text-xs">
                点任意一天，右侧看当天完整时间线
              </CardFrameDescription>
              <CardFrameAction>
                <div className="flex items-center gap-1">
                  <Button
                    size="xs"
                    variant="outline"
                    className={BTN_XS_CLS}
                    onClick={() => setActiveMonthKey((prev) => shiftMonthKey(prev, -1))}
                  >
                    上月
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    className={BTN_XS_CLS}
                    onClick={() => setActiveMonthKey((prev) => shiftMonthKey(prev, 1))}
                  >
                    下月
                  </Button>
                </div>
              </CardFrameAction>
            </CardFrameHeader>

            <Card className="p-3 sm:p-3.5">
              {/* Weekday Header */}
              <div className="mb-2 grid grid-cols-7 gap-1.5">
                {WEEKDAYS_MON_FIRST.map((dayLabel, idx) => (
                  <div
                    key={dayLabel}
                    className={cn(
                      'py-1 text-center text-[11.5px] font-semibold',
                      idx >= 5 ? 'text-muted-foreground/75' : 'text-muted-foreground',
                    )}
                  >
                    周{dayLabel}
                  </div>
                ))}
              </div>

              {/* Calendar Grid */}
              <div className="grid grid-cols-7 gap-1.5">
                {monthCells.map((cell) => {
                  const dayItems = entriesByDate.get(cell.dateStr) ?? [];
                  const isSelected = cell.dateStr === selectedDateStr;
                  const isToday = cell.dateStr === todayStr;

                  return (
                    <button
                      key={cell.dateStr}
                      type="button"
                      onClick={() => selectDate(cell.dateStr)}
                      aria-pressed={isSelected}
                      aria-label={`${formatChineseDate(cell.dateStr)}，${dayItems.length} 条记录`}
                      className={cn(
                        'flex min-h-24 flex-col items-start gap-1.5 rounded-xl border p-2 text-left transition-all outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-26',
                        !cell.inMonth && 'opacity-45',
                        isSelected
                          ? 'border-foreground bg-card shadow-xs ring-2 ring-foreground/10'
                          : dayItems.length > 0
                            ? 'border-border/85 bg-background/75 hover:border-foreground/30 hover:bg-card'
                            : 'border-border/55 bg-muted/15 hover:border-border hover:bg-card/70',
                      )}
                    >
                      <div className="flex w-full items-center justify-between gap-1">
                        <span
                          className={cn(
                            'inline-flex h-5.5 min-w-5.5 items-center justify-center rounded-md px-1 font-mono text-xs font-semibold tabular-nums',
                            isToday
                              ? 'bg-primary text-primary-foreground'
                              : isSelected
                                ? 'text-foreground'
                                : cell.isWeekend
                                  ? 'text-muted-foreground'
                                  : 'text-foreground/90',
                          )}
                        >
                          {cell.dayNum}
                        </span>

                        {dayItems.length > 0 ? (
                          <Badge
                            size="sm"
                            variant={isSelected ? 'default' : 'secondary'}
                            className="h-4 min-w-4 px-1 font-mono text-[10px] sm:h-4 sm:text-[10px]"
                          >
                            {dayItems.length}
                          </Badge>
                        ) : null}
                      </div>

                      {dayItems.length > 0 ? (
                        <div className="flex w-full flex-col gap-1 overflow-hidden">
                          {dayItems.slice(0, 3).map((item) => {
                            const projMeta = getProjectMeta(item.project);
                            return (
                              <div
                                key={item.id}
                                className="flex items-center gap-1.5 rounded-md bg-muted/65 px-1.5 py-0.5 text-[11px] leading-tight text-foreground"
                              >
                                <span
                                  aria-hidden="true"
                                  className={cn(
                                    'size-1.5 shrink-0 rounded-full',
                                    projMeta.dotClass,
                                  )}
                                />
                                <span className="truncate">{item.title}</span>
                              </div>
                            );
                          })}
                          {dayItems.length > 3 ? (
                            <span className="px-1 font-mono text-[10.5px] text-muted-foreground">
                              +{dayItems.length - 3} 条
                            </span>
                          ) : null}
                        </div>
                      ) : null}
                    </button>
                  );
                })}
              </div>
            </Card>

            {monthStats.activeProjects.length > 0 ? (
              <CardFrameFooter className="flex flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5 text-xs text-muted-foreground">
                <span className="font-medium">本月涉及项目：</span>
                {monthStats.activeProjects.map((name) => {
                  const meta = getProjectMeta(name);
                  return (
                    <span
                      key={name}
                      className="inline-flex items-center gap-1.5 text-foreground/85"
                    >
                      <span
                        aria-hidden="true"
                        className={cn('size-2 rounded-full', meta.dotClass)}
                      />
                      <span>{name}</span>
                    </span>
                  );
                })}
              </CardFrameFooter>
            ) : null}
          </CardFrame>

          {/* Right: Selected Day Timeline Inspector */}
          <CardFrame className="xl:sticky xl:top-32">
            <CardFrameHeader className="py-3.5">
              <CardFrameTitle className="flex flex-wrap items-center gap-2 text-sm">
                <span>
                  {formatChineseDate(selectedDateStr)} {getWeekdayCn(selectedDateStr)}
                </span>
                {selectedDateStr === todayStr ? (
                  <Badge variant="default" size="sm" className={BADGE_CLS}>
                    今天
                  </Badge>
                ) : null}
              </CardFrameTitle>
              <CardFrameDescription className="text-xs">
                {selectedDayEntries.length > 0
                  ? `当天共 ${selectedDayEntries.length} 条记录 · 按时间顺序排列`
                  : '这一天还没有记录'}
              </CardFrameDescription>
              <CardFrameAction>
                <div className="flex items-center gap-1">
                  <Button
                    size="icon-xs"
                    variant="outline"
                    title="前一天"
                    aria-label="前一天"
                    onClick={() => selectDate(shiftDateStr(selectedDateStr, -1))}
                  >
                    <CaretLeftIcon className="size-3.5" />
                  </Button>
                  <Button
                    size="icon-xs"
                    variant="outline"
                    title="后一天"
                    aria-label="后一天"
                    onClick={() => selectDate(shiftDateStr(selectedDateStr, 1))}
                  >
                    <CaretRightIcon className="size-3.5" />
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    className={BTN_XS_CLS}
                    onClick={() => openAddDialog(selectedDateStr)}
                  >
                    <PlusIcon className="size-3.5" />
                    <span>补一条</span>
                  </Button>
                </div>
              </CardFrameAction>
            </CardFrameHeader>

            <Card className="p-4 xl:max-h-[calc(100dvh-235px)] xl:overflow-y-auto">
              {selectedDayEntries.length === 0 ? (
                <Empty className="py-10 md:py-12">
                  <EmptyHeader>
                    <EmptyMedia variant="icon">
                      <ClockIcon />
                    </EmptyMedia>
                    <EmptyTitle className="text-base">
                      {hasFilters ? '当前筛选下没有记录' : '这一天还是空的'}
                    </EmptyTitle>
                    <EmptyDescription className="text-xs">
                      {hasFilters
                        ? '点上方「重置」查看当天全部项目记录，或切换到其他日期。'
                        : '点左侧有数字角标的日期查看当天做了什么，或者随手补一条。'}
                    </EmptyDescription>
                  </EmptyHeader>
                  <EmptyContent>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => openAddDialog(selectedDateStr)}
                    >
                      <PlusIcon className="size-3.5" />
                      <span>给这一天记一条</span>
                    </Button>
                  </EmptyContent>
                </Empty>
              ) : (
                <div className="flex flex-col">
                  {selectedDayEntries.map((entry, idx) => (
                    <TimelineEntryRow
                      key={entry.id}
                      entry={entry}
                      isLast={idx === selectedDayEntries.length - 1}
                      onRequestDelete={setDeleteTarget}
                    />
                  ))}
                </div>
              )}
            </Card>
          </CardFrame>
        </div>
      ) : (
        /* VIEW 2: REVERSE CHRONOLOGICAL FEED */
        <div className="flex flex-col gap-3.5">
          {feedDateGroups.length === 0 ? (
            <Card className="p-6">
              <Empty className="py-10">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <ListBulletsIcon />
                  </EmptyMedia>
                  <EmptyTitle className="text-base">没有找到匹配的时间线记录</EmptyTitle>
                  <EmptyDescription className="text-xs">
                    试试清空搜索词或切换项目筛选，或者直接记一条新的进展。
                  </EmptyDescription>
                </EmptyHeader>
                <EmptyContent>
                  <Button size="sm" variant="outline" onClick={() => openAddDialog()}>
                    <PlusIcon className="size-3.5" />
                    <span>记一条</span>
                  </Button>
                </EmptyContent>
              </Empty>
            </Card>
          ) : (
            feedDateGroups.map((group) => (
              <CardFrame key={group.dateStr}>
                <CardFrameHeader className="py-3">
                  <CardFrameTitle className="flex items-center gap-2 text-sm">
                    <span>
                      {formatChineseDate(group.dateStr)} {getWeekdayCn(group.dateStr)}
                    </span>
                    {group.dateStr === todayStr ? (
                      <Badge variant="default" size="sm" className={BADGE_CLS}>
                        今天
                      </Badge>
                    ) : null}
                    <Badge
                      variant="secondary"
                      size="sm"
                      className={cn(BADGE_CLS, 'font-mono font-normal')}
                    >
                      {group.items.length} 条
                    </Badge>
                  </CardFrameTitle>
                  <CardFrameAction>
                    <Button
                      size="xs"
                      variant="ghost"
                      className={BTN_XS_CLS}
                      onClick={() => {
                        selectDate(group.dateStr);
                        setView('calendar');
                      }}
                    >
                      <CalendarBlankIcon className="size-3.5" />
                      <span>在日历中看</span>
                    </Button>
                  </CardFrameAction>
                </CardFrameHeader>

                <Card className="p-4">
                  <div className="flex flex-col">
                    {group.items.map((entry, idx) => (
                      <TimelineEntryRow
                        key={entry.id}
                        entry={entry}
                        isLast={idx === group.items.length - 1}
                        onRequestDelete={setDeleteTarget}
                      />
                    ))}
                  </div>
                </Card>
              </CardFrame>
            ))
          )}
        </div>
      )}

      {/* ADD ENTRY DIALOG */}
      <Dialog open={addOpen} onOpenChange={setAddOpen}>
        <DialogPopup className="max-w-lg">
          <form onSubmit={handleSubmitAdd} className="flex min-h-0 flex-col">
            <DialogHeader>
              <DialogTitle className="text-lg">记一条时间线</DialogTitle>
              <DialogDescription>
                按项目与时间点落盘，方便随时按日历复盘做了什么和冒出的想法。
              </DialogDescription>
            </DialogHeader>

            <DialogPanel className="flex flex-col gap-3.5">
              {/* Row 1: Date & Time */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
                  <span>日期</span>
                  <Input
                    type="date"
                    required
                    value={form.date}
                    onChange={(e) => setForm((prev) => ({ ...prev, date: e.target.value }))}
                  />
                </label>

                <div className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
                  <div className="flex items-center justify-between">
                    <span>时间</span>
                    <button
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          allDay: !prev.allDay,
                          time: prev.allDay ? prev.time || getShanghaiNowTimeStr() : prev.time,
                        }))
                      }
                      className="text-[11px] font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground"
                    >
                      {form.allDay ? '改填具体钟点' : '设为全天'}
                    </button>
                  </div>
                  {form.allDay ? (
                    <div className="flex h-8.5 items-center rounded-lg border border-dashed border-input bg-muted/40 px-3 text-xs text-muted-foreground sm:h-7.5">
                      全天记录（不绑定钟点）
                    </div>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <Input
                        type="time"
                        value={form.time}
                        onChange={(e) => setForm((prev) => ({ ...prev, time: e.target.value }))}
                        aria-label="开始时间"
                      />
                      <span className="text-muted-foreground">–</span>
                      <Input
                        type="time"
                        value={form.endTime}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            endTime: e.target.value,
                          }))
                        }
                        aria-label="结束时间（可选）"
                        placeholder="可选"
                      />
                    </div>
                  )}
                </div>
              </div>

              {/* Row 2: Project & Category */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
                  <span>所属项目</span>
                  <Select
                    value={form.projectChoice}
                    onValueChange={(value) => {
                      if (value) {
                        setForm((prev) => ({ ...prev, projectChoice: value }));
                      }
                    }}
                  >
                    <SelectTrigger size="default">
                      <SelectValue placeholder="选择项目" />
                    </SelectTrigger>
                    <SelectPopup>
                      {TIMELINE_PROJECTS.map((proj) => (
                        <SelectItem key={proj.name} value={proj.name}>
                          {proj.name}
                        </SelectItem>
                      ))}
                      <SelectItem value={CUSTOM_PROJECT_VALUE}>自定义项目...</SelectItem>
                    </SelectPopup>
                  </Select>
                </div>

                <div className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
                  <span>记录类型</span>
                  <Select
                    value={form.category}
                    onValueChange={(value) => {
                      if (value) {
                        setForm((prev) => ({
                          ...prev,
                          category: value as TimelineCategory,
                        }));
                      }
                    }}
                  >
                    <SelectTrigger size="default">
                      <SelectValue placeholder="选择类型" />
                    </SelectTrigger>
                    <SelectPopup>
                      {TIMELINE_CATEGORIES.map((cat) => (
                        <SelectItem key={cat.id} value={cat.id}>
                          {cat.label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </div>
              </div>

              {form.projectChoice === CUSTOM_PROJECT_VALUE ? (
                <label className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
                  <span>自定义项目名称</span>
                  <Input
                    value={form.customProject}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        customProject: e.target.value,
                      }))
                    }
                    placeholder="例如：新工具灵感 / 产品演示"
                  />
                </label>
              ) : null}

              {/* Row 3: Title */}
              <label className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
                <span>做了什么 / 核心事件</span>
                <Input
                  required
                  value={form.title}
                  onChange={(e) => setForm((prev) => ({ ...prev, title: e.target.value }))}
                  placeholder="一句话写清楚，例如：上线 Anthropic IPO Style Film 新 Skill"
                />
              </label>

              {/* Row 4: Summary */}
              <label className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
                <span>补充说明（可选）</span>
                <textarea
                  rows={3}
                  value={form.summary}
                  onChange={(e) => setForm((prev) => ({ ...prev, summary: e.target.value }))}
                  placeholder="关键结果、决策理由或留给下次的提醒，1–2 句话就够"
                  className="w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground shadow-xs/5 outline-none ring-ring/24 transition-shadow placeholder:text-muted-foreground/72 focus-visible:border-ring focus-visible:ring-[3px]"
                />
              </label>

              {/* Row 5: Optional Link */}
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-[0.85fr_1.15fr]">
                <label className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
                  <span>链接名称（可选）</span>
                  <Input
                    value={form.linkLabel}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        linkLabel: e.target.value,
                      }))
                    }
                    placeholder="例如：线上链接 / 在线文档"
                  />
                </label>
                <label className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
                  <span>链接地址（可选）</span>
                  <Input
                    type="url"
                    value={form.linkUrl}
                    onChange={(e) => setForm((prev) => ({ ...prev, linkUrl: e.target.value }))}
                    placeholder="https://..."
                  />
                </label>
              </div>

              {formError ? (
                <p className="rounded-lg bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
                  {formError}
                </p>
              ) : null}
            </DialogPanel>

            <DialogFooter>
              <DialogClose render={<Button variant="outline" size="sm" />}>取消</DialogClose>
              <Button type="submit" size="sm" loading={submitting}>
                保存记录
              </Button>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>

      {/* DELETE CONFIRMATION DIALOG */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>删除这条时间线记录？</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget
                ? `将删除「${formatChineseDate(deleteTarget.date)} ${formatEntryTimeLabel(deleteTarget)} · ${deleteTarget.title}」，删除后无法直接恢复。`
                : null}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" size="sm" />}>
              保留
            </AlertDialogClose>
            <Button
              variant="destructive"
              size="sm"
              loading={deleting}
              onClick={handleConfirmDelete}
            >
              确认删除
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </div>
  );
}
