'use client';

import { Popover } from '@base-ui/react/popover';
import {
  ArrowSquareOutIcon,
  CaretLeftIcon,
  CaretRightIcon,
  CheckIcon,
  LightningIcon,
  PlusIcon,
  TrashIcon,
} from '@phosphor-icons/react';
import Link from 'next/link';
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
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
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
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
  MAINLINE_SCOPE_META,
  MAINLINE_SCOPES,
  MAINLINE_STATUS_META,
  MAINLINE_STATUSES,
  compareMainlineTasks,
  computeTaskReorder,
  extractProjectTag,
  formatBoardDayHeading,
  formatWeekRangeLabel,
  getWeekDates,
  getWeekMondayStr,
  inferMainlineScope,
  shiftDateStr,
  type MainlineScope,
  type MainlineStatus,
  type MainlineTask,
} from '@/lib/mainline-board';

import { usePick } from '@/components/locale-provider';
import { yihuimindConfig } from '@/lib/config';
import styles from './mainline-board.module.css';

const DEFAULT_PROJECT_TAGS = yihuimindConfig.timeline.projects.slice(0, 4).map((p) => p.name);

const STATUS_SELECT_ITEMS = MAINLINE_STATUSES.map((status) => ({
  value: status,
  label: MAINLINE_STATUS_META[status].label,
}));

const SCOPE_SELECT_ITEMS = MAINLINE_SCOPES.map((scope) => ({
  value: scope,
  label: MAINLINE_SCOPE_META[scope].label,
}));

function sortTasks(list: MainlineTask[]): MainlineTask[] {
  return [...list].sort(compareMainlineTasks);
}

function computeNextSortOrderForStatus(
  tasks: MainlineTask[],
  taskId: string,
  targetDate: string,
  nextStatus: MainlineStatus,
  prevStatus: MainlineStatus,
  dateChanged = false,
): number | undefined {
  if (nextStatus === 'done' && (prevStatus !== 'done' || dateChanged)) {
    const maxOrder = tasks
      .filter((item) => item.taskDate === targetDate && item.id !== taskId)
      .reduce((max, item) => Math.max(max, item.sortOrder), -1);
    return maxOrder + 1;
  }
  if (nextStatus !== 'done' && (prevStatus === 'done' || dateChanged)) {
    const maxActiveOrder = tasks
      .filter(
        (item) => item.taskDate === targetDate && item.id !== taskId && item.status !== 'done',
      )
      .reduce((max, item) => Math.max(max, item.sortOrder), -1);
    return maxActiveOrder + 1;
  }
  return undefined;
}

function resolveDropBeforeTaskId(
  columnEl: HTMLElement,
  clientY: number,
  draggingId: string,
  isDraggingDone: boolean,
): string | null {
  const cards = Array.from(columnEl.querySelectorAll<HTMLElement>('[data-task-id]')).filter(
    (cardEl) => {
      const id = cardEl.dataset.taskId;
      return Boolean(id) && id !== draggingId;
    },
  );

  const activeCards = cards.filter((cardEl) => cardEl.dataset.taskDone !== 'true');
  const doneCards = cards.filter((cardEl) => cardEl.dataset.taskDone === 'true');

  if (!isDraggingDone) {
    for (const cardEl of activeCards) {
      const rect = cardEl.getBoundingClientRect();
      if (clientY < rect.top + rect.height / 2) {
        return cardEl.dataset.taskId ?? null;
      }
    }
    return doneCards[0]?.dataset.taskId ?? null;
  }

  for (const cardEl of doneCards) {
    const rect = cardEl.getBoundingClientRect();
    if (clientY < rect.top + rect.height / 2) {
      return cardEl.dataset.taskId ?? null;
    }
  }
  return null;
}

export function MainlineBoard({
  initialTasks,
  initialOverdueCount = 0,
  initialWeekStart,
  currentWeekStart,
  todayStr,
  initialWeeklyPlanHref,
}: {
  initialTasks: MainlineTask[];
  initialOverdueCount?: number;
  initialWeekStart: string;
  currentWeekStart: string;
  todayStr: string;
  initialWeeklyPlanHref: string;
}) {
  const t = usePick();
  const [tasks, setTasks] = React.useState<MainlineTask[]>(() => sortTasks(initialTasks));
  const [overdueCount, setOverdueCount] = React.useState<number>(initialOverdueCount);
  const [rollingOver, setRollingOver] = React.useState(false);
  const [weekStart, setWeekStart] = React.useState<string>(initialWeekStart);
  const [weeklyPlanHref, setWeeklyPlanHref] = React.useState<string>(initialWeeklyPlanHref);
  const [loadingWeek, setLoadingWeek] = React.useState(false);

  const [projectFilter, setProjectFilter] = React.useState<string>('ALL');
  const [hideDone, setHideDone] = React.useState(false);
  const [boardNotice, setBoardNotice] = React.useState<string | null>(null);
  const [inFlightTaskIds, setInFlightTaskIds] = React.useState<Record<string, boolean>>({});
  const [openStatusPopoverId, setOpenStatusPopoverId] = React.useState<string | null>(null);

  // Drag-and-drop state
  const [draggingTaskId, setDraggingTaskId] = React.useState<string | null>(null);
  const [dropTarget, setDropTarget] = React.useState<{
    dateStr: string;
    beforeTaskId: string | null;
  } | null>(null);
  const [reordering, setReordering] = React.useState(false);
  const lastDragEndAtRef = React.useRef(0);
  const noDragPointerDownRef = React.useRef(false);

  // Per-column inline quick-create state
  const [inlineCreateDate, setInlineCreateDate] = React.useState<string | null>(null);
  const [inlineTitle, setInlineTitle] = React.useState('');
  const [inlineSubmitting, setInlineSubmitting] = React.useState(false);

  // Create / Edit dialog state
  const [dialogOpen, setDialogOpen] = React.useState(false);
  const [editingTask, setEditingTask] = React.useState<MainlineTask | null>(null);
  const [formTitle, setFormTitle] = React.useState('');
  const [formDate, setFormDate] = React.useState(todayStr);
  const [formStatus, setFormStatus] = React.useState<MainlineStatus>('todo');
  const [formScope, setFormScope] = React.useState<MainlineScope>('company');
  const [scopeTouched, setScopeTouched] = React.useState(false);
  const [formSubmitting, setFormSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState<string | null>(null);

  // Delete confirmation dialog state
  const [deleteTarget, setDeleteTarget] = React.useState<MainlineTask | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const weekDates = React.useMemo(() => getWeekDates(weekStart), [weekStart]);

  const projectFilterItems = React.useMemo(() => {
    const tags = new Set<string>(DEFAULT_PROJECT_TAGS);
    for (const task of tasks) {
      if (task.projectTag) tags.add(task.projectTag);
    }
    if (projectFilter !== 'ALL') tags.add(projectFilter);
    return [
      { value: 'ALL', label: '全部项目' },
      ...Array.from(tags).map((tag) => ({ value: tag, label: tag })),
    ];
  }, [tasks, projectFilter]);

  const visibleTasksByDate = React.useMemo(() => {
    const grouped = new Map<string, MainlineTask[]>();
    for (const d of weekDates) grouped.set(d, []);

    for (const task of tasks) {
      if (hideDone && task.status === 'done') continue;
      if (projectFilter !== 'ALL' && task.projectTag !== projectFilter) {
        continue;
      }
      const bucket = grouped.get(task.taskDate);
      if (bucket) bucket.push(task);
    }
    return grouped;
  }, [tasks, weekDates, hideDone, projectFilter]);

  const loadWeek = React.useCallback(async (targetMondayStr: string, keepNotice = false) => {
    setLoadingWeek(true);
    if (!keepNotice) setBoardNotice(null);
    try {
      const res = await fetch(`/api/mainline-board?week=${encodeURIComponent(targetMondayStr)}`, {
        cache: 'no-store',
      });
      const data = (await res.json()) as {
        items?: MainlineTask[];
        overdueCount?: number;
        weeklyPlanHref?: string;
        error?: string;
      };
      if (!res.ok) {
        setBoardNotice(data.error ?? '加载该周主线任务失败，请重试。');
        return;
      }
      setTasks(sortTasks(data.items ?? []));
      if (typeof data.overdueCount === 'number') {
        setOverdueCount(data.overdueCount);
      }
      setWeekStart(targetMondayStr);
      setWeeklyPlanHref(data.weeklyPlanHref ?? '/docs/daily-planning');
      setInlineCreateDate(null);
      setInlineTitle('');
      setDraggingTaskId(null);
      setDropTarget(null);
      if (typeof window !== 'undefined') {
        const url = new URL(window.location.href);
        url.searchParams.set('week', targetMondayStr);
        window.history.replaceState(null, '', url.toString());
      }
    } catch {
      setBoardNotice('网络异常，暂时无法切换周视图。');
    } finally {
      setLoadingWeek(false);
    }
  }, []);

  const openCreateDialog = React.useCallback(
    (prefillDate?: string) => {
      setEditingTask(null);
      setFormTitle('');
      setFormDate(prefillDate ?? (weekDates.includes(todayStr) ? todayStr : weekStart));
      setFormStatus('todo');
      setFormScope('company');
      setScopeTouched(false);
      setFormError(null);
      setDialogOpen(true);
    },
    [todayStr, weekDates, weekStart],
  );

  const openEditDialog = React.useCallback((task: MainlineTask) => {
    setEditingTask(task);
    setFormTitle(task.title);
    setFormDate(task.taskDate);
    setFormStatus(task.status);
    setFormScope(task.scope);
    setScopeTouched(true);
    setFormError(null);
    setDialogOpen(true);
  }, []);

  async function handleStatusSelect(task: MainlineTask, nextStatus: MainlineStatus) {
    setOpenStatusPopoverId(null);
    if (task.status === nextStatus || inFlightTaskIds[task.id]) return;

    const prevTask = task;
    const nextSortOrder = computeNextSortOrderForStatus(
      tasks,
      task.id,
      task.taskDate,
      nextStatus,
      task.status,
    );
    setBoardNotice(null);
    setInFlightTaskIds((prev) => ({ ...prev, [task.id]: true }));
    setTasks((prev) =>
      sortTasks(
        prev.map((item) =>
          item.id === task.id
            ? {
                ...item,
                status: nextStatus,
                ...(nextSortOrder !== undefined ? { sortOrder: nextSortOrder } : {}),
              }
            : item,
        ),
      ),
    );

    try {
      const res = await fetch('/api/mainline-board', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'update_mainline_task',
          input: {
            id: task.id,
            expectedVersion: task.version,
            status: nextStatus,
            ...(nextSortOrder !== undefined ? { sortOrder: nextSortOrder } : {}),
            idempotencyKey: crypto.randomUUID(),
          },
        }),
      });
      const data = (await res.json()) as MainlineTask & {
        error?: string;
        code?: string;
      };
      if (!res.ok) {
        if (res.status === 409 || data.code === 'version_conflict') {
          setBoardNotice('这张卡片刚在其他地方被修改，已为你同步最新状态。');
          await loadWeek(weekStart, true);
        } else {
          setTasks((prev) =>
            sortTasks(prev.map((item) => (item.id === task.id ? prevTask : item))),
          );
          setBoardNotice(data.error ?? '状态切换失败，已恢复原状态。');
        }
        return;
      }

      setTasks((prev) => sortTasks(prev.map((item) => (item.id === task.id ? data : item))));
    } catch {
      setTasks((prev) => sortTasks(prev.map((item) => (item.id === task.id ? prevTask : item))));
      setBoardNotice('网络异常，状态未能保存。');
    } finally {
      setInFlightTaskIds((prev) => {
        const next = { ...prev };
        delete next[task.id];
        return next;
      });
    }
  }

  async function handleSubmitDialog(event: React.FormEvent) {
    event.preventDefault();
    const trimmedTitle = formTitle.trim();
    if (!trimmedTitle) {
      setFormError('请填写一句话任务名称。');
      return;
    }

    setFormSubmitting(true);
    setFormError(null);
    try {
      const isEdit = Boolean(editingTask);
      const action = isEdit ? 'update_mainline_task' : 'create_mainline_task';
      const editSortOrder = isEdit
        ? computeNextSortOrderForStatus(
            tasks,
            editingTask!.id,
            formDate,
            formStatus,
            editingTask!.status,
            formDate !== editingTask!.taskDate,
          )
        : undefined;
      const input = isEdit
        ? {
            id: editingTask!.id,
            expectedVersion: editingTask!.version,
            taskDate: formDate,
            title: trimmedTitle,
            status: formStatus,
            scope: formScope,
            ...(editSortOrder !== undefined ? { sortOrder: editSortOrder } : {}),
            idempotencyKey: crypto.randomUUID(),
          }
        : {
            taskDate: formDate,
            title: trimmedTitle,
            status: formStatus,
            scope: formScope,
            expectedVersion: 0,
            idempotencyKey: crypto.randomUUID(),
          };

      const res = await fetch('/api/mainline-board', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, input }),
      });
      const data = (await res.json()) as MainlineTask & {
        error?: string;
        code?: string;
      };
      if (!res.ok) {
        if (res.status === 409 || data.code === 'version_conflict') {
          setFormError('该卡片版本已变化，请关闭后刷新再编辑。');
          await loadWeek(weekStart, true);
        } else {
          setFormError(data.error ?? '保存失败，请稍后重试。');
        }
        return;
      }

      setDialogOpen(false);
      const targetMonday = getWeekMondayStr(data.taskDate);
      if (targetMonday !== weekStart) {
        await loadWeek(targetMonday);
      } else {
        setTasks((prev) => {
          const exists = prev.some((item) => item.id === data.id);
          return sortTasks(
            exists ? prev.map((item) => (item.id === data.id ? data : item)) : [...prev, data],
          );
        });
      }
    } catch {
      setFormError('网络异常，未能保存任务。');
    } finally {
      setFormSubmitting(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const res = await fetch('/api/mainline-board', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'delete_mainline_task',
          input: {
            id: deleteTarget.id,
            expectedVersion: deleteTarget.version,
            idempotencyKey: crypto.randomUUID(),
          },
        }),
      });
      const data = (await res.json()) as { error?: string };
      if (!res.ok) {
        setBoardNotice(data.error ?? '删除失败，请刷新后重试。');
        setDeleteTarget(null);
        return;
      }
      setTasks((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      setDeleteTarget(null);
      setDialogOpen(false);
    } catch {
      setBoardNotice('网络异常，未能删除任务。');
    } finally {
      setDeleting(false);
    }
  }

  async function handleDropTask(
    draggedId: string,
    targetDate: string,
    beforeTaskId: string | null,
  ) {
    if (reordering) return;
    const plan = computeTaskReorder(tasks, draggedId, targetDate, beforeTaskId);
    if (!plan) return;

    const prevTasks = tasks;
    setReordering(true);
    setBoardNotice(null);
    setTasks(plan.nextTasks);

    try {
      const res = await fetch('/api/mainline-board', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reorder_mainline_tasks',
          input: {
            items: plan.updates,
            idempotencyKey: crypto.randomUUID(),
          },
        }),
      });
      const data = (await res.json()) as {
        items?: MainlineTask[];
        error?: string;
        code?: string;
      };
      if (!res.ok) {
        if (res.status === 409 || data.code === 'version_conflict') {
          setBoardNotice('卡片刚在其他地方被修改，已为你同步最新顺序。');
          await loadWeek(weekStart, true);
        } else {
          setTasks(prevTasks);
          setBoardNotice(data.error ?? '调整顺序失败，已恢复原位置。');
        }
        return;
      }

      const updatedById = new Map((data.items ?? []).map((item) => [item.id, item]));
      setTasks((prev) => sortTasks(prev.map((item) => updatedById.get(item.id) ?? item)));
    } catch {
      setTasks(prevTasks);
      setBoardNotice('网络异常，顺序未能保存。');
    } finally {
      setReordering(false);
    }
  }

  function openInlineCreate(dateStr: string) {
    setInlineCreateDate(dateStr);
    setInlineTitle('');
    setBoardNotice(null);
  }

  async function submitInlineCreate(dateStr: string) {
    if (inlineSubmitting) return;
    const trimmed = inlineTitle.trim();
    if (!trimmed) {
      setInlineCreateDate(null);
      setInlineTitle('');
      return;
    }

    setInlineSubmitting(true);
    setBoardNotice(null);
    try {
      const res = await fetch('/api/mainline-board', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'create_mainline_task',
          input: {
            taskDate: dateStr,
            title: trimmed,
            status: 'todo',
            expectedVersion: 0,
            idempotencyKey: crypto.randomUUID(),
          },
        }),
      });
      const data = (await res.json()) as MainlineTask & { error?: string };
      if (!res.ok) {
        setBoardNotice(data.error ?? '新建任务失败，请稍后重试。');
        return;
      }

      setTasks((prev) => sortTasks([...prev, data]));
      setInlineCreateDate(null);
      setInlineTitle('');
      if (projectFilter !== 'ALL' && data.projectTag !== projectFilter) {
        setBoardNotice(
          `已创建到 ${dateStr}（标签：${data.projectTag || '未标注'}），切换到「全部项目」即可看到。`,
        );
      }
    } catch {
      setBoardNotice('网络异常，未能创建任务。');
    } finally {
      setInlineSubmitting(false);
    }
  }

  const isCurrentWeek = weekStart === currentWeekStart;
  const visibleOverdueInWeek = tasks.filter(
    (t) =>
      t.taskDate < todayStr &&
      t.status !== 'done' &&
      (projectFilter === 'ALL' || t.projectTag === projectFilter),
  ).length;
  const displayOverdueCount =
    projectFilter === 'ALL' ? Math.max(overdueCount, visibleOverdueInWeek) : visibleOverdueInWeek;

  async function handleRolloverOverdue() {
    if (rollingOver || displayOverdueCount <= 0) return;
    setRollingOver(true);
    setBoardNotice(null);
    try {
      const res = await fetch('/api/mainline-board', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'rollover_overdue_tasks',
          input: {
            targetDate: todayStr,
            ...(projectFilter !== 'ALL' ? { projectTag: projectFilter } : {}),
            idempotencyKey: crypto.randomUUID(),
          },
        }),
      });
      const data = (await res.json()) as { movedCount?: number; error?: string };
      if (!res.ok) {
        setBoardNotice(data.error ?? '顺延任务失败，请稍后重试。');
        return;
      }
      await loadWeek(currentWeekStart, true);
      if (projectFilter === 'ALL') setOverdueCount(0);
      setBoardNotice(`已将 ${data.movedCount ?? 0} 条未完成任务顺延到今天。`);
    } catch {
      setBoardNotice('网络异常，未能顺延未完成任务。');
    } finally {
      setRollingOver(false);
    }
  }

  return (
    <div className={styles.boardWrap}>
      {/* Single-line sticky minimalist toolbar */}
      <Card className="sticky top-2 z-20 rounded-2xl bg-card/96 px-3.5 py-2.5 backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="m-0 text-sm font-bold tracking-tight text-foreground">
              {t('主线看板', 'Mainline Board')}
            </h1>

            <div className="inline-flex h-8 items-center gap-0.5 rounded-lg border border-input bg-background px-0.5 shadow-xs/5 sm:h-7">
              <Button
                size="icon-xs"
                variant="ghost"
                title={t('上周', 'Previous week')}
                aria-label={t('上周', 'Previous week')}
                disabled={loadingWeek}
                onClick={() => loadWeek(shiftDateStr(weekStart, -7))}
              >
                <CaretLeftIcon className="size-3.5" />
              </Button>
              <span className="min-w-26 px-2 text-center font-mono text-xs font-semibold text-foreground tabular-nums">
                {formatWeekRangeLabel(weekStart)}
              </span>
              <Button
                size="icon-xs"
                variant="ghost"
                title={t('下周', 'Next week')}
                aria-label={t('下周', 'Next week')}
                disabled={loadingWeek}
                onClick={() => loadWeek(shiftDateStr(weekStart, 7))}
              >
                <CaretRightIcon className="size-3.5" />
              </Button>
              {!isCurrentWeek ? (
                <Button
                  size="xs"
                  variant="ghost"
                  className="text-xs"
                  disabled={loadingWeek}
                  onClick={() => loadWeek(currentWeekStart)}
                >
                  {t('本周', 'This week')}
                </Button>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <Select
              items={projectFilterItems}
              value={projectFilter}
              onValueChange={(value) => {
                if (value) setProjectFilter(value);
              }}
            >
              <SelectTrigger
                aria-label={t('按项目筛选', 'Filter by project')}
                size="sm"
                className="w-auto min-w-28 text-xs"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectPopup align="end">
                {projectFilterItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>

            {displayOverdueCount > 0 ? (
              <Button
                size="xs"
                variant="outline"
                className="h-8 gap-1 px-2.5 text-xs sm:h-7 sm:text-xs"
                disabled={rollingOver || loadingWeek}
                onClick={() => void handleRolloverOverdue()}
                title={t(
                  '把今天之前尚未完成的历史任务一键归拢到今天列',
                  'Roll over unfinished tasks from past days to today',
                )}
              >
                <LightningIcon className="size-3.5 text-[var(--ym-blue)]" weight="fill" />
                <span>
                  {t(
                    `顺延未完到今天 (${displayOverdueCount})`,
                    `Roll over overdue (${displayOverdueCount})`,
                  )}
                </span>
              </Button>
            ) : null}

            <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground select-none">
              <Switch
                checked={hideDone}
                onCheckedChange={setHideDone}
                aria-label={t('隐藏已完成', 'Hide completed')}
              />
              <span>{t('隐藏已完成', 'Hide done')}</span>
            </label>

            <Link
              href={weeklyPlanHref}
              className="inline-flex h-7 items-center gap-1 rounded-md border border-input bg-background px-2.5 text-xs font-medium text-foreground shadow-xs/5 transition-colors hover:bg-accent/60"
            >
              <span>{t('查看周计划', 'Weekly Plan')}</span>
              <ArrowSquareOutIcon className="size-3 opacity-70" />
            </Link>

            <Button
              size="xs"
              variant="default"
              className="h-8 px-2.5 text-xs sm:h-7 sm:text-xs"
              onClick={() => openCreateDialog()}
            >
              <PlusIcon className="size-3.5" weight="bold" />
              <span>{t('新建', 'New')}</span>
            </Button>
          </div>
        </div>
      </Card>

      {boardNotice ? (
        <div
          role="status"
          className="flex items-center justify-between gap-2 rounded-xl border border-amber-500/30 bg-amber-500/8 px-3.5 py-2 text-xs text-amber-900"
        >
          <span>{boardNotice}</span>
          <button
            type="button"
            onClick={() => setBoardNotice(null)}
            className="text-[11px] font-medium underline underline-offset-2"
          >
            关闭
          </button>
        </div>
      ) : null}

      {/* Seven-column Mon–Sun grid (strictly 2-line cards) */}
      <div className={styles.calendarScroll} tabIndex={0} aria-label="七天主线看板，可横向滚动">
        <div className={styles.weekGrid}>
          {weekDates.map((dateStr) => {
            const dayTasks = visibleTasksByDate.get(dateStr) ?? [];
            const isToday = dateStr === todayStr;
            const isDropColumnActive = dropTarget?.dateStr === dateStr;
            const isInlineOpen = inlineCreateDate === dateStr;

            return (
              <section
                key={dateStr}
                className={
                  isDropColumnActive ? `${styles.dayCol} ${styles.dayColDropActive}` : styles.dayCol
                }
                data-date={dateStr}
                onDragOver={(e) => {
                  if (!draggingTaskId || reordering) return;
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'move';
                  const isDraggingDone =
                    tasks.find((item) => item.id === draggingTaskId)?.status === 'done';
                  const nextBefore = resolveDropBeforeTaskId(
                    e.currentTarget,
                    e.clientY,
                    draggingTaskId,
                    isDraggingDone,
                  );
                  setDropTarget((prev) =>
                    prev && prev.dateStr === dateStr && prev.beforeTaskId === nextBefore
                      ? prev
                      : { dateStr, beforeTaskId: nextBefore },
                  );
                }}
                onDragLeave={(e) => {
                  if (
                    !e.currentTarget.contains(e.relatedTarget as Node | null) &&
                    dropTarget?.dateStr === dateStr
                  ) {
                    setDropTarget(null);
                  }
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  const dragId = draggingTaskId || e.dataTransfer.getData('text/plain');
                  const isDraggingDone =
                    tasks.find((item) => item.id === dragId)?.status === 'done';
                  const nextBefore =
                    dropTarget?.dateStr === dateStr
                      ? dropTarget.beforeTaskId
                      : dragId
                        ? resolveDropBeforeTaskId(
                            e.currentTarget,
                            e.clientY,
                            dragId,
                            isDraggingDone,
                          )
                        : null;
                  lastDragEndAtRef.current = Date.now();
                  noDragPointerDownRef.current = false;
                  setDraggingTaskId(null);
                  setDropTarget(null);
                  if (dragId) {
                    void handleDropTask(dragId, dateStr, nextBefore);
                  }
                }}
              >
                <div
                  className={
                    isToday ? `${styles.dayHeader} ${styles.dayHeaderToday}` : styles.dayHeader
                  }
                >
                  <h2 className={styles.dayHeading}>
                    {isToday ? (
                      <span className={styles.todayDot} aria-label="今天" title="今天" />
                    ) : null}
                    <span>{formatBoardDayHeading(dateStr)}</span>
                  </h2>
                </div>

                <div className={styles.cardsList}>
                  {dayTasks.map((task) => {
                    const statusMeta = MAINLINE_STATUS_META[task.status];
                    const isPopoverOpen = openStatusPopoverId === task.id;
                    const isSaving = Boolean(inFlightTaskIds[task.id]);
                    const isDone = task.status === 'done';
                    const isDragging = draggingTaskId === task.id;
                    const showIndicatorBefore =
                      isDropColumnActive && dropTarget?.beforeTaskId === task.id;

                    return (
                      <React.Fragment key={task.id}>
                        {showIndicatorBefore ? (
                          <div className={styles.dropIndicator} aria-hidden="true" />
                        ) : null}
                        <article
                          className={[
                            styles.taskCard,
                            isDone ? styles.taskCardDone : '',
                            isDragging ? styles.taskCardDragging : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                          data-task-id={task.id}
                          data-task-done={isDone ? 'true' : 'false'}
                          draggable={!reordering && !isSaving}
                          onPointerDownCapture={(e) => {
                            noDragPointerDownRef.current = Boolean(
                              (e.target as HTMLElement | null)?.closest('[data-no-drag="true"]'),
                            );
                          }}
                          onPointerUp={() => {
                            noDragPointerDownRef.current = false;
                          }}
                          onDragStart={(e) => {
                            if (noDragPointerDownRef.current) {
                              e.preventDefault();
                              return;
                            }
                            setOpenStatusPopoverId(null);
                            e.dataTransfer.effectAllowed = 'move';
                            e.dataTransfer.setData('text/plain', task.id);
                            setDraggingTaskId(task.id);
                          }}
                          onDragEnd={() => {
                            lastDragEndAtRef.current = Date.now();
                            noDragPointerDownRef.current = false;
                            setDraggingTaskId(null);
                            setDropTarget(null);
                          }}
                        >
                          <div
                            role="button"
                            tabIndex={0}
                            className={styles.taskTitleBtn}
                            onClick={() => {
                              if (Date.now() - lastDragEndAtRef.current < 150) {
                                return;
                              }
                              openEditDialog(task);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                openEditDialog(task);
                              }
                            }}
                          >
                            {task.title}
                          </div>

                          <Popover.Root
                            open={isPopoverOpen}
                            onOpenChange={(open) => setOpenStatusPopoverId(open ? task.id : null)}
                          >
                            <Popover.Trigger
                              className={styles.statusTrigger}
                              data-no-drag="true"
                              draggable={false}
                              disabled={isSaving}
                              style={{ color: statusMeta.textColor }}
                              aria-label={`切换状态（当前：${statusMeta.label}）`}
                            >
                              <span
                                aria-hidden="true"
                                className={styles.statusDot}
                                style={{ backgroundColor: statusMeta.dotColor }}
                              />
                              <span>{statusMeta.label}</span>
                            </Popover.Trigger>

                            <Popover.Portal>
                              <Popover.Positioner
                                sideOffset={6}
                                align="start"
                                collisionPadding={12}
                                className="z-60"
                              >
                                <Popover.Popup
                                  className={styles.statusPopup}
                                  aria-label="选择任务状态"
                                >
                                  {MAINLINE_STATUSES.map((st) => {
                                    const opt = MAINLINE_STATUS_META[st];
                                    const active = task.status === st;
                                    return (
                                      <button
                                        key={st}
                                        type="button"
                                        className={styles.statusOption}
                                        style={{ color: opt.textColor }}
                                        onClick={() => handleStatusSelect(task, st)}
                                      >
                                        <span className={styles.statusOptionLeft}>
                                          <span
                                            aria-hidden="true"
                                            className={styles.statusDot}
                                            style={{
                                              backgroundColor: opt.dotColor,
                                            }}
                                          />
                                          <span>{opt.label}</span>
                                        </span>
                                        {active ? <CheckIcon size={13} weight="bold" /> : null}
                                      </button>
                                    );
                                  })}
                                </Popover.Popup>
                              </Popover.Positioner>
                            </Popover.Portal>
                          </Popover.Root>
                        </article>
                      </React.Fragment>
                    );
                  })}

                  {isDropColumnActive && dropTarget?.beforeTaskId === null ? (
                    <div className={styles.dropIndicator} aria-hidden="true" />
                  ) : null}

                  <div className={styles.inlineAddWrap} data-no-drag="true">
                    {isInlineOpen ? (
                      <form
                        className={styles.inlineCreateCard}
                        onSubmit={(e) => {
                          e.preventDefault();
                          void submitInlineCreate(dateStr);
                        }}
                        onBlur={(e) => {
                          if (
                            !e.currentTarget.contains(e.relatedTarget as Node | null) &&
                            !inlineTitle.trim() &&
                            !inlineSubmitting
                          ) {
                            setInlineCreateDate(null);
                            setInlineTitle('');
                          }
                        }}
                      >
                        <input
                          type="text"
                          autoFocus
                          className={styles.inlineCreateInput}
                          placeholder="输入任务，回车新建…"
                          value={inlineTitle}
                          disabled={inlineSubmitting}
                          onChange={(e) => setInlineTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (
                              e.key === 'Enter' &&
                              !e.nativeEvent.isComposing &&
                              e.keyCode !== 229
                            ) {
                              e.preventDefault();
                              void submitInlineCreate(dateStr);
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              setInlineCreateDate(null);
                              setInlineTitle('');
                            }
                          }}
                        />
                        <div className={styles.inlineCreateActions}>
                          <button
                            type="button"
                            className={styles.inlineCreateCancel}
                            disabled={inlineSubmitting}
                            onClick={() => {
                              setInlineCreateDate(null);
                              setInlineTitle('');
                            }}
                          >
                            取消
                          </button>
                          <button
                            type="submit"
                            className={styles.inlineCreateSave}
                            disabled={inlineSubmitting || !inlineTitle.trim()}
                          >
                            {inlineSubmitting ? '保存中…' : '添加'}
                          </button>
                        </div>
                      </form>
                    ) : (
                      <button
                        type="button"
                        className={styles.inlineAddTrigger}
                        onClick={() => openInlineCreate(dateStr)}
                      >
                        <PlusIcon size={12} weight="bold" aria-hidden="true" />
                        <span>新建</span>
                      </button>
                    )}
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      </div>

      {/* Create / Edit Task Dialog */}
      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogPopup className="max-w-md">
          <form onSubmit={handleSubmitDialog} className="flex min-h-0 flex-col">
            <DialogHeader>
              <DialogTitle className="text-lg">
                {editingTask ? '编辑主线任务' : '新建主线任务'}
              </DialogTitle>
              <DialogDescription>
                卡片保留极简两行展示；详细分工和交付写在同周周计划里。
              </DialogDescription>
            </DialogHeader>

            <DialogPanel className="flex flex-col gap-3.5">
              <label className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
                <span>一句话任务</span>
                <Input
                  required
                  value={formTitle}
                  onChange={(e) => {
                    const nextTitle = e.target.value;
                    setFormTitle(nextTitle);
                    if (!scopeTouched) {
                      setFormScope(inferMainlineScope(extractProjectTag(nextTitle), nextTitle));
                    }
                  }}
                  placeholder="例如：【Acme Studio】发布新版本引导页 MVP"
                />
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
                  <span>日期</span>
                  <Input
                    type="date"
                    required
                    value={formDate}
                    onChange={(e) => setFormDate(e.target.value)}
                  />
                </label>

                <div className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
                  <span>状态</span>
                  <Select
                    items={STATUS_SELECT_ITEMS}
                    value={formStatus}
                    onValueChange={(value) => {
                      if (value) setFormStatus(value as MainlineStatus);
                    }}
                  >
                    <SelectTrigger size="default">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectPopup>
                      {STATUS_SELECT_ITEMS.map((item) => (
                        <SelectItem key={item.value} value={item.value}>
                          {item.label}
                        </SelectItem>
                      ))}
                    </SelectPopup>
                  </Select>
                </div>
              </div>

              <div className="flex flex-col gap-1.5 text-xs font-medium text-foreground">
                <span>任务分类（在 yihuimind.config.ts 中自定义）</span>
                <Select
                  items={SCOPE_SELECT_ITEMS}
                  value={formScope}
                  onValueChange={(value) => {
                    if (value) {
                      setScopeTouched(true);
                      setFormScope(value as MainlineScope);
                    }
                  }}
                >
                  <SelectTrigger size="default">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectPopup>
                    {SCOPE_SELECT_ITEMS.map((item) => (
                      <SelectItem key={item.value} value={item.value}>
                        {item.label}
                      </SelectItem>
                    ))}
                  </SelectPopup>
                </Select>
              </div>

              {formError ? (
                <p className="rounded-lg bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive">
                  {formError}
                </p>
              ) : null}
            </DialogPanel>

            <DialogFooter className="sm:justify-between">
              <div>
                {editingTask ? (
                  <Button
                    type="button"
                    variant="destructive-outline"
                    size="sm"
                    onClick={() => setDeleteTarget(editingTask)}
                  >
                    <TrashIcon className="size-3.5" />
                    <span>删除</span>
                  </Button>
                ) : null}
              </div>
              <div className="flex flex-col-reverse gap-2 sm:flex-row">
                <DialogClose render={<Button variant="outline" size="sm" />}>取消</DialogClose>
                <Button type="submit" size="sm" loading={formSubmitting}>
                  保存
                </Button>
              </div>
            </DialogFooter>
          </form>
        </DialogPopup>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <AlertDialog
        open={Boolean(deleteTarget)}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>删除这条主线任务？</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget
                ? `将把「${deleteTarget.taskDate} · ${deleteTarget.title}」移出主线看板（数据库保留软删除记录与审计）。`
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
