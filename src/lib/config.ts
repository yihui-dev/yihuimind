import { yihuimindConfig } from '../../yihuimind.config';

export { yihuimindConfig };
export type {
  BoardScopeConfig,
  DashboardProjectConfig,
  MarketingAccountConfig,
  YihuiMindConfig,
  TimelineProjectPreset,
} from '../../yihuimind.config';

export type WorkspaceLocale = 'en' | 'zh';

function envBool(value: string | undefined, fallback: boolean): boolean {
  if (value === undefined || value === '') return fallback;
  return !['0', 'false', 'off', 'no'].includes(value.trim().toLowerCase());
}

export function getEnabledModules() {
  return {
    inbox: envBool(process.env.YIHUIMIND_MODULE_INBOX, yihuimindConfig.modules.inbox),
    skills: envBool(process.env.YIHUIMIND_MODULE_SKILLS, yihuimindConfig.modules.skills),
    marketing: envBool(process.env.YIHUIMIND_MODULE_MARKETING, yihuimindConfig.modules.marketing),
    dashboard: envBool(process.env.YIHUIMIND_MODULE_DASHBOARD, yihuimindConfig.modules.dashboard),
    xBookmarks: envBool(
      process.env.YIHUIMIND_MODULE_X_BOOKMARKS,
      yihuimindConfig.modules.xBookmarks ?? true,
    ),
  };
}

function isValidTimeZone(tz: string): boolean {
  if (!tz || !/^[A-Za-z0-9_\/+-]+$/.test(tz)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function getWorkspaceTimezone(): string {
  const fromEnv =
    typeof process !== 'undefined' ? process.env?.YIHUIMIND_TIMEZONE?.trim() : undefined;
  const candidate = fromEnv || yihuimindConfig.locale.timezone || 'UTC';
  return isValidTimeZone(candidate) ? candidate : 'UTC';
}

export function normalizeLocale(raw?: string | null): WorkspaceLocale {
  const value = (raw ?? '').trim().toLowerCase();
  if (value.startsWith('en')) return 'en';
  return 'zh';
}

export function getWorkspaceLocale(): WorkspaceLocale {
  const fromEnv =
    typeof process !== 'undefined' ? process.env?.YIHUIMIND_LOCALE?.trim() : undefined;
  return normalizeLocale(fromEnv || yihuimindConfig.locale.language || 'zh');
}

export function getPublicBaseUrl(): string {
  return process.env.YIHUIMIND_PUBLIC_URL || yihuimindConfig.brand.publicUrl;
}
