// 营销动作的渠道与类型枚举。看板、MCP 工具和数据文件共用这一份。
export const ACTION_CHANNELS = {
  x: { label: 'X', mono: 'X' },
  instagram: { label: 'Instagram', mono: 'IG' },
  threads: { label: 'Threads', mono: 'Th' },
  facebook: { label: 'Facebook', mono: 'FB' },
  youtube: { label: 'YouTube', mono: 'YT' },
  tiktok: { label: 'TikTok', mono: 'TT' },
  xiaohongshu: { label: '小红书', mono: '小' },
  bilibili: { label: 'B站', mono: 'B' },
  wechat: { label: '公众号', mono: '微' },
  douyin: { label: '抖音', mono: '抖' },
  reddit: { label: 'Reddit', mono: 'Rd' },
  producthunt: { label: 'Product Hunt', mono: 'PH' },
  backlink: { label: '外链', mono: '链' },
  blog: { label: '博客文章', mono: '博' },
  email: { label: '邮件', mono: '邮' },
  release: { label: '版本发布', mono: '版' },
  community: { label: '社群', mono: '群' },
  other: { label: '其他', mono: '·' },
} as const;

export type ActionChannel = keyof typeof ACTION_CHANNELS;

export const ACTION_TYPES = [
  'post',
  'video',
  'short',
  'live',
  'backlink',
  'launch',
  'release',
  'email',
  'ad',
  'collab',
  'reply',
  'other',
] as const;
export type ActionType = (typeof ACTION_TYPES)[number];

export type ActionImpact = {
  /** 计算所用的指标名，例如 visitors / first_downloads */
  metric: string;
  /** 动作日起 7 天日均 */
  after7: number | null;
  /** 动作前 7 天日均 */
  before7: number | null;
  /** (after7 - before7) / before7 */
  delta: number | null;
  computedAt: string;
};

export type MarketingAction = {
  id: string;
  date: string;
  channel: ActionChannel;
  type: ActionType;
  title: string;
  url: string | null;
  metrics?: Record<string, number>;
  expect?: string;
  note?: string;
  status: 'published' | 'scheduled' | 'draft' | 'removed';
  recordedAt: string;
  source?: string;
  impact: ActionImpact | null;
};

export type MarketingActionFile = {
  version: number;
  project: string;
  note?: string;
  items: MarketingAction[];
};

export function channelMeta(channel: string) {
  return ACTION_CHANNELS[channel as ActionChannel] ?? ACTION_CHANNELS.other;
}

/** 渠道字母标（内联 SVG data URI），不依赖外网图标库。 */
export function channelIconUrl(channel: string) {
  const t = channelMeta(channel).mono;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 20 20"><circle cx="10" cy="10" r="10" fill="#202020"/><text x="10" y="${t.length > 1 ? 13.5 : 14.5}" font-size="${t.length > 1 ? 9 : 11}" font-family="system-ui,sans-serif" font-weight="700" text-anchor="middle" fill="#fff">${t}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}
