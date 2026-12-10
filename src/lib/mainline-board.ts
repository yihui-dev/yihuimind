import { getWorkspaceTimezone, yihuimindConfig } from './config';

export const MAINLINE_STATUSES = ['todo', 'in_progress', 'done'] as const;
export type MainlineStatus = (typeof MAINLINE_STATUSES)[number];

export const MAINLINE_SCOPES = ['company', 'personal'] as const;
export type MainlineScope = (typeof MAINLINE_SCOPES)[number];

export const MAINLINE_STATUS_META: Record<
  MainlineStatus,
  { label: string; dotColor: string; textColor: string }
> = {
  todo: { label: '待开发', dotColor: '#26d25f', textColor: '#167538' },
  in_progress: { label: '执行中', dotColor: '#2588ff', textColor: '#1258b8' },
  done: { label: '已完成', dotColor: '#8a8a8a', textColor: '#666666' },
};

export const MAINLINE_SCOPE_META: Record<MainlineScope, { label: string; shortLabel: string }> = {
  company: yihuimindConfig.board.scopes.company,
  personal: {
    label: yihuimindConfig.board.scopes.personal.label,
    shortLabel: yihuimindConfig.board.scopes.personal.shortLabel,
  },
};

export interface MainlineTask {
  id: string;
  taskDate: string;
  title: string;
  projectTag: string;
  scope: MainlineScope;
  status: MainlineStatus;
  sortOrder: number;
  version: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

export interface MainlineReorderUpdate {
  id: string;
  expectedVersion: number;
  taskDate: string;
  sortOrder: number;
}

export function compareMainlineTasks(a: MainlineTask, b: MainlineTask): number {
  const dateCmp = a.taskDate.localeCompare(b.taskDate);
  if (dateCmp !== 0) return dateCmp;
  const doneCmp = Number(a.status === 'done') - Number(b.status === 'done');
  if (doneCmp !== 0) return doneCmp;
  return (
    a.sortOrder - b.sortOrder || a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id)
  );
}

export function computeTaskReorder(
  allTasks: MainlineTask[],
  draggedId: string,
  targetDate: string,
  beforeTaskId: string | null,
): { nextTasks: MainlineTask[]; updates: MainlineReorderUpdate[] } | null {
  const dragged = allTasks.find((task) => task.id === draggedId);
  if (!dragged || beforeTaskId === draggedId) return null;

  const sourceDate = dragged.taskDate;
  const originalSourceCol = allTasks
    .filter((task) => task.taskDate === sourceDate)
    .sort(compareMainlineTasks);
  const sourceWithoutDragged = originalSourceCol.filter((task) => task.id !== draggedId);

  const partitionColumn = (column: MainlineTask[]) => {
    const sorted = [...column].sort(compareMainlineTasks);
    return {
      active: sorted.filter((task) => task.status !== 'done'),
      done: sorted.filter((task) => task.status === 'done'),
    };
  };

  const reindexColumn = (active: MainlineTask[], done: MainlineTask[]): MainlineTask[] =>
    [...active, ...done].map((task, index) => ({ ...task, sortOrder: index }));

  const insertIntoBucket = (column: MainlineTask[], item: MainlineTask): MainlineTask[] => {
    const { active, done } = partitionColumn(column);
    if (item.status === 'done') {
      if (beforeTaskId === null) {
        done.push(item);
      } else {
        const doneIdx = done.findIndex((task) => task.id === beforeTaskId);
        if (doneIdx !== -1) {
          done.splice(doneIdx, 0, item);
        } else {
          // Dropping a done card above an active card places it at the top of the done section
          done.unshift(item);
        }
      }
    } else if (beforeTaskId !== null) {
      const activeIdx = active.findIndex((task) => task.id === beforeTaskId);
      if (activeIdx !== -1) {
        active.splice(activeIdx, 0, item);
      } else {
        // Active cards cannot sit underneath done cards; clamp to end of active section
        active.push(item);
      }
    } else {
      active.push(item);
    }
    return reindexColumn(active, done);
  };

  const reindexedById = new Map<string, MainlineTask>();

  if (sourceDate === targetDate) {
    const nextCol = insertIntoBucket(sourceWithoutDragged, dragged);
    const sameOrder =
      originalSourceCol.length === nextCol.length &&
      originalSourceCol.every((task, index) => task.id === nextCol[index]?.id);
    if (sameOrder) return null;

    for (const task of nextCol) {
      reindexedById.set(task.id, task);
    }
  } else {
    const { active: srcActive, done: srcDone } = partitionColumn(sourceWithoutDragged);
    for (const task of reindexColumn(srcActive, srcDone)) {
      reindexedById.set(task.id, task);
    }

    const targetCol = allTasks
      .filter((task) => task.taskDate === targetDate)
      .sort(compareMainlineTasks);
    const movedDragged: MainlineTask = { ...dragged, taskDate: targetDate };
    const nextTargetCol = insertIntoBucket(targetCol, movedDragged);
    for (const task of nextTargetCol) {
      reindexedById.set(task.id, task);
    }
  }

  const updates: MainlineReorderUpdate[] = [];
  for (const original of allTasks) {
    const updated = reindexedById.get(original.id);
    if (!updated) continue;
    if (updated.taskDate !== original.taskDate || updated.sortOrder !== original.sortOrder) {
      updates.push({
        id: original.id,
        expectedVersion: original.version,
        taskDate: updated.taskDate,
        sortOrder: updated.sortOrder,
      });
    }
  }

  if (updates.length === 0) return null;

  const nextTasks = allTasks
    .map((task) => reindexedById.get(task.id) ?? task)
    .sort(compareMainlineTasks);

  return { nextTasks, updates };
}

export interface ParsedBoardHtmlTask {
  id: string;
  taskDate: string;
  title: string;
  projectTag: string;
  scope: MainlineScope;
  status: MainlineStatus;
  sortOrder: number;
}

const PERSONAL_SCOPE_KEYWORDS = yihuimindConfig.board.scopes.personal.keywords;

const WEEKDAY_NAMES_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

function getWorkspaceDayFormatter() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: getWorkspaceTimezone(),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
}

export function extractProjectTag(title: string): string {
  const match = /【([^】]+)】/.exec(title);
  return match ? match[1].trim() : '';
}

export function inferMainlineScope(projectTag: string, title: string): MainlineScope {
  const combined = `${projectTag} ${title}`;
  return PERSONAL_SCOPE_KEYWORDS.some((kw) => combined.includes(kw)) ? 'personal' : 'company';
}

export function isValidDateStr(value?: string | null): value is string {
  if (typeof value !== 'string') return false;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function getShanghaiTodayStr(now: Date = new Date()): string {
  const parts = getWorkspaceDayFormatter().formatToParts(now);
  const map: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  return `${map.year}-${map.month}-${map.day}`;
}

function parseUtcDate(dateStr: string): Date {
  if (!isValidDateStr(dateStr)) {
    throw new Error(`Invalid YYYY-MM-DD date: ${dateStr}`);
  }
  return new Date(`${dateStr}T00:00:00Z`);
}

export function shiftDateStr(dateStr: string, days: number): string {
  const date = parseUtcDate(dateStr);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function getWeekMondayStr(dateStr: string): string {
  const date = parseUtcDate(dateStr);
  const day = date.getUTCDay(); // 0 (Sun) .. 6 (Sat)
  const diffToMonday = day === 0 ? -6 : 1 - day;
  return shiftDateStr(dateStr, diffToMonday);
}

export function getWeekDates(mondayStr: string): string[] {
  const monday = getWeekMondayStr(mondayStr);
  return Array.from({ length: 7 }, (_, i) => shiftDateStr(monday, i));
}

export function formatBoardDayHeading(dateStr: string): string {
  const date = parseUtcDate(dateStr);
  const weekday = WEEKDAY_NAMES_ZH[date.getUTCDay()];
  const mmdd = dateStr.slice(5);
  return `${weekday} · ${mmdd}`;
}

export function formatWeekRangeLabel(mondayStr: string): string {
  const start = getWeekMondayStr(mondayStr);
  const end = shiftDateStr(start, 6);
  const fmt = (d: string) => `${d.slice(5, 7)}/${d.slice(8, 10)}`;
  return `${fmt(start)} 至 ${fmt(end)}`;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&nbsp;/g, ' ');
}

function stripHtmlTags(input: string): string {
  return decodeHtmlEntities(input.replace(/<[^>]+>/g, '')).trim();
}

export function parseWeeklyBoardHtml(html: string): ParsedBoardHtmlTask[] {
  const tasks: ParsedBoardHtmlTask[] = [];
  const dayRegex =
    /<section\b[^>]*class=["'][^"']*\bday\b[^"']*["'][^>]*data-date=["'](\d{4}-\d{2}-\d{2})["'][^>]*>([\s\S]*?)<\/section>/gi;

  for (const dayMatch of html.matchAll(dayRegex)) {
    const taskDate = dayMatch[1];
    const sectionBody = dayMatch[2];
    const taskRegex =
      /<article\b[^>]*class=["'][^"']*\btask\b[^"']*["'][^>]*data-task-id=["']([^"']+)["'][^>]*>([\s\S]*?)<\/article>/gi;

    let sortOrder = 0;
    for (const taskMatch of sectionBody.matchAll(taskRegex)) {
      const id = taskMatch[1].trim();
      const articleBody = taskMatch[2];
      const titleMatch = /<h3\b[^>]*>([\s\S]*?)<\/h3>/i.exec(articleBody);
      const statusMatch =
        /<div\b[^>]*class=["']([^"']*\bstatus\b[^"']*)["'][^>]*>([\s\S]*?)<\/div>/i.exec(
          articleBody,
        );
      if (!id || !titleMatch) continue;

      const title = stripHtmlTags(titleMatch[1]);
      if (!title) continue;

      const statusClasses = statusMatch?.[1] ?? '';
      const statusText = statusMatch ? stripHtmlTags(statusMatch[2]) : '';
      let status: MainlineStatus = 'todo';
      if (/\bactive\b/i.test(statusClasses) || statusText === '执行中') {
        status = 'in_progress';
      } else if (/\bdone\b/i.test(statusClasses) || statusText === '已完成') {
        status = 'done';
      }

      const projectTag = extractProjectTag(title);
      const scope = inferMainlineScope(projectTag, title);
      tasks.push({
        id,
        taskDate,
        title,
        projectTag,
        scope,
        status,
        sortOrder,
      });
      sortOrder += 1;
    }
  }

  return tasks;
}
