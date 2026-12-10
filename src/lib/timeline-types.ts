import { z } from 'zod';
import { getWorkspaceTimezone, yihuimindConfig } from './config';

export const TIMELINE_CATEGORY_VALUES = [
  'release',
  'dev',
  'marketing',
  'content',
  'ops',
  'idea',
  'milestone',
] as const;

export type TimelineCategory = (typeof TIMELINE_CATEGORY_VALUES)[number];

export const timelineLinkSchema = z.object({
  label: z.string().trim().min(1).max(80),
  url: z.string().trim().url(),
});

export const timelineEntrySchema = z.object({
  id: z.string().trim().min(1).max(120),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式需为 YYYY-MM-DD'),
  time: z
    .string()
    .regex(/^\d{2}:\d{2}$/, '时间格式需为 HH:mm')
    .nullable(),
  endTime: z
    .string()
    .regex(/^\d{2}:\d{2}$/, '结束时间格式需为 HH:mm')
    .optional(),
  project: z.string().trim().min(1).max(40),
  category: z.enum(TIMELINE_CATEGORY_VALUES),
  title: z.string().trim().min(1).max(160),
  summary: z.string().trim().max(600).optional(),
  links: z.array(timelineLinkSchema).max(8).optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(8).optional(),
  createdAt: z.string().trim().min(1),
});

export const createTimelineEntrySchema = z.object({
  id: z.string().trim().min(1).max(120).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式需为 YYYY-MM-DD'),
  time: z
    .union([z.string().regex(/^\d{2}:\d{2}$/, '时间格式需为 HH:mm'), z.literal(''), z.null()])
    .optional()
    .transform((v) => (!v ? null : v)),
  endTime: z
    .union([z.string().regex(/^\d{2}:\d{2}$/, '结束时间格式需为 HH:mm'), z.literal(''), z.null()])
    .optional()
    .transform((v) => (!v ? undefined : v)),
  project: z.string().trim().min(1, '请选择或填写项目').max(40),
  category: z.enum(TIMELINE_CATEGORY_VALUES).default('milestone'),
  title: z.string().trim().min(1, '请填写标题').max(160),
  summary: z
    .string()
    .trim()
    .max(600)
    .optional()
    .transform((v) => (v ? v : undefined)),
  links: z.array(timelineLinkSchema).max(8).optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(8).optional(),
});

export const timelineStoreSchema = z.object({
  version: z.number().int().positive(),
  updatedAt: z.string(),
  entries: z.array(timelineEntrySchema),
});

export type TimelineLink = z.infer<typeof timelineLinkSchema>;
export type TimelineEntry = z.infer<typeof timelineEntrySchema>;
export type CreateTimelineEntryInput = z.input<typeof createTimelineEntrySchema>;
export type TimelineStore = z.infer<typeof timelineStoreSchema>;

export interface TimelineProjectMeta {
  name: string;
  dotClass: string;
  chipBgClass: string;
}

export const TIMELINE_PROJECTS: TimelineProjectMeta[] = yihuimindConfig.timeline.projects;

const PROJECT_META_MAP = new Map<string, TimelineProjectMeta>(
  TIMELINE_PROJECTS.map((item) => [item.name, item]),
);

const FALLBACK_PROJECT_STYLES: Pick<TimelineProjectMeta, 'dotClass' | 'chipBgClass'>[] = [
  {
    dotClass: 'bg-cyan-500',
    chipBgClass: 'bg-cyan-500/8 text-cyan-700 dark:text-cyan-300',
  },
  {
    dotClass: 'bg-teal-500',
    chipBgClass: 'bg-teal-500/8 text-teal-700 dark:text-teal-300',
  },
  {
    dotClass: 'bg-indigo-500',
    chipBgClass: 'bg-indigo-500/8 text-indigo-700 dark:text-indigo-300',
  },
];

export function getProjectMeta(project: string): TimelineProjectMeta {
  const known = PROJECT_META_MAP.get(project);
  if (known) return known;
  let hash = 0;
  for (let i = 0; i < project.length; i += 1) {
    hash = (hash * 31 + project.charCodeAt(i)) >>> 0;
  }
  const style = FALLBACK_PROJECT_STYLES[hash % FALLBACK_PROJECT_STYLES.length];
  return { name: project, ...style };
}

export interface TimelineCategoryMeta {
  id: TimelineCategory;
  label: string;
  badgeVariant: 'success' | 'info' | 'warning' | 'secondary' | 'outline' | 'default';
}

const DEFAULT_TIMELINE_CATEGORIES: TimelineCategoryMeta[] = [
  { id: 'release', label: '上线发布', badgeVariant: 'success' },
  { id: 'dev', label: '产品开发', badgeVariant: 'info' },
  { id: 'marketing', label: '营销分发', badgeVariant: 'warning' },
  { id: 'content', label: '内容创作', badgeVariant: 'outline' },
  { id: 'ops', label: '日常运营', badgeVariant: 'secondary' },
  { id: 'idea', label: '奇思妙想', badgeVariant: 'outline' },
  { id: 'milestone', label: '节点复盘', badgeVariant: 'default' },
];

export const TIMELINE_CATEGORIES: TimelineCategoryMeta[] = yihuimindConfig.timeline.categories
  ?.length
  ? yihuimindConfig.timeline.categories
  : DEFAULT_TIMELINE_CATEGORIES;

export const CATEGORY_META_MAP = new Map<TimelineCategory, TimelineCategoryMeta>(
  TIMELINE_CATEGORIES.map((item) => [item.id, item]),
);

export function getCategoryMeta(category: TimelineCategory): TimelineCategoryMeta {
  return CATEGORY_META_MAP.get(category) ?? TIMELINE_CATEGORIES[0];
}

/* ---------- 日期与排序工具（统一工作台时区，避免 SSR/CSR 水合差异） ---------- */

function getWorkspacePartsFormatter() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: getWorkspaceTimezone(),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function getShanghaiNowParts(now = new Date()): Record<string, string> {
  const map: Record<string, string> = {};
  for (const part of getWorkspacePartsFormatter().formatToParts(now)) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }
  return map;
}

export function getShanghaiTodayDateStr(now = new Date()): string {
  const p = getShanghaiNowParts(now);
  return `${p.year}-${p.month}-${p.day}`;
}

export function getShanghaiNowTimeStr(now = new Date()): string {
  const p = getShanghaiNowParts(now);
  const hour = p.hour === '24' ? '00' : p.hour;
  return `${hour}:${p.minute}`;
}

export function isValidDateStr(value?: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  const probe = new Date(Date.UTC(y, m - 1, d));
  return probe.getUTCFullYear() === y && probe.getUTCMonth() === m - 1 && probe.getUTCDate() === d;
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function toUtcDateKey(date: Date): string {
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

export function parseDateStrUtc(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function shiftDateStr(dateStr: string, deltaDays: number): string {
  const dt = parseDateStrUtc(dateStr);
  dt.setUTCDate(dt.getUTCDate() + deltaDays);
  return toUtcDateKey(dt);
}

export function getMonthKey(dateStr: string): string {
  return dateStr.slice(0, 7);
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + deltaMonths, 1));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}`;
}

export function formatChineseMonth(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  return `${y}年${m}月`;
}

const WEEKDAY_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'] as const;

export function getWeekdayCn(dateStr: string): string {
  const dt = parseDateStrUtc(dateStr);
  return WEEKDAY_CN[dt.getUTCDay()];
}

export interface CalendarCell {
  dateStr: string;
  dayNum: number;
  inMonth: boolean;
  isWeekend: boolean;
}

/** 生成周一为第一列的月历格子（35 或 42 格）。 */
export function buildMonthCalendarCells(monthKey: string): CalendarCell[] {
  const [year, month] = monthKey.split('-').map(Number);
  const firstDay = new Date(Date.UTC(year, month - 1, 1));
  const lastDay = new Date(Date.UTC(year, month, 0));
  // Mon=0 .. Sun=6
  const startOffset = (firstDay.getUTCDay() + 6) % 7;
  const totalDaysInMonth = lastDay.getUTCDate();
  const totalCells = startOffset + totalDaysInMonth <= 35 ? 35 : 42;

  const cells: CalendarCell[] = [];
  for (let i = 0; i < totalCells; i += 1) {
    const dt = new Date(Date.UTC(year, month - 1, 1 - startOffset + i));
    const dateStr = toUtcDateKey(dt);
    const dayOfWeek = dt.getUTCDay();
    cells.push({
      dateStr,
      dayNum: dt.getUTCDate(),
      inMonth: dt.getUTCMonth() === month - 1 && dt.getUTCFullYear() === year,
      isWeekend: dayOfWeek === 0 || dayOfWeek === 6,
    });
  }
  return cells;
}

/** 单日内排序：全天排在最前，其余按 HH:mm 从早到晚。 */
export function sortDayEntries(entries: TimelineEntry[]): TimelineEntry[] {
  return [...entries].sort((a, b) => {
    if (a.time === null && b.time !== null) return -1;
    if (a.time !== null && b.time === null) return 1;
    if (a.time !== b.time) return (a.time ?? '').localeCompare(b.time ?? '');
    return a.createdAt.localeCompare(b.createdAt);
  });
}

/** 格式化时间段标签，例如 "21:35"、"21:36–21:54" 或 "全天"。 */
export function formatEntryTimeLabel(entry: Pick<TimelineEntry, 'time' | 'endTime'>): string {
  if (!entry.time) return '全天';
  if (entry.endTime && entry.endTime !== entry.time) {
    return `${entry.time}–${entry.endTime}`;
  }
  return entry.time;
}
