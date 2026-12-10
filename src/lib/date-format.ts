import { getWorkspaceTimezone } from './config';

function getDateFormatter() {
  return new Intl.DateTimeFormat('zh-CN-u-nu-latn', {
    timeZone: getWorkspaceTimezone(),
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  });
}

function getDateTimeFormatter() {
  return new Intl.DateTimeFormat('zh-CN-u-nu-latn', {
    timeZone: getWorkspaceTimezone(),
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

function extractParts(formatter: Intl.DateTimeFormat, date: Date): Record<string, string> {
  const map: Record<string, string> = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }
  return map;
}

/**
 * 将日期字符串（YYYY-MM-DD 或 ISO 时间戳）统一格式化为中文日期，例如「2026年11月17日」。
 * 使用固定 Asia/Shanghai 时区，避免 SSR 与客户端出现水合不一致。
 */
export function formatChineseDate(value?: string | null): string {
  if (!value) return '—';
  const trimmed = value.trim();
  if (!trimmed) return '—';

  const dateOnlyMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (dateOnlyMatch) {
    const [, year, month, day] = dateOnlyMatch;
    return `${Number(year)}年${Number(month)}月${Number(day)}日`;
  }

  // Postgres 中由 YYYY-MM-DD 写入 TIMESTAMPTZ 的零点 UTC 时间戳，保持原日历日语义
  const utcMidnightMatch = /^(\d{4})-(\d{2})-(\d{2})T00:00:00(?:\.000)?Z$/i.exec(trimmed);
  if (utcMidnightMatch) {
    const [, year, month, day] = utcMidnightMatch;
    return `${Number(year)}年${Number(month)}月${Number(day)}日`;
  }

  const timestamp = Date.parse(trimmed);
  if (!Number.isFinite(timestamp)) {
    return trimmed;
  }

  const parts = extractParts(getDateFormatter(), new Date(timestamp));
  return `${parts.year}年${parts.month}月${parts.day}日`;
}

/**
 * 将时间戳格式化为中文日期时间，例如「2026年11月17日 12:22」。
 * 若原始值本身仅精确到日期（YYYY-MM-DD 或 T00:00:00.000Z），则不伪造具体钟点，返回「2026年11月17日」。
 */
export function formatChineseDateTime(value?: string | null): string {
  if (!value) return '—';
  const trimmed = value.trim();
  if (!trimmed) return '—';

  if (
    /^(\d{4})-(\d{1,2})-(\d{1,2})$/.test(trimmed) ||
    /^(\d{4})-(\d{2})-(\d{2})T00:00:00(?:\.000)?Z$/i.test(trimmed)
  ) {
    return formatChineseDate(trimmed);
  }

  const timestamp = Date.parse(trimmed);
  if (!Number.isFinite(timestamp)) {
    return trimmed;
  }

  const parts = extractParts(getDateTimeFormatter(), new Date(timestamp));
  return `${parts.year}年${parts.month}月${parts.day}日 ${parts.hour}:${parts.minute}`;
}

/**
 * Locale-aware compact date formatting for EN ('Dec 10, 2026') and ZH ('2026年12月10日').
 */
export function formatDisplayDate(value?: string | null, locale: 'en' | 'zh' = 'zh'): string {
  if (locale !== 'en') return formatChineseDate(value);
  if (!value) return '—';
  const trimmed = value.trim();
  if (!trimmed) return '—';

  const dateOnlyMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(trimmed);
  if (dateOnlyMatch) {
    const [, y, m, d] = dateOnlyMatch;
    const dt = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), 12));
    return new Intl.DateTimeFormat('en-US', {
      timeZone: 'UTC',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(dt);
  }
  const ts = Date.parse(trimmed);
  if (!Number.isFinite(ts)) return trimmed;
  return new Intl.DateTimeFormat('en-US', {
    timeZone: getWorkspaceTimezone(),
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(ts));
}
