import { yihuimindConfig } from '@/lib/config';
import type { MarketingScheduleRecord } from '@/lib/marketing-schedule';

export type DemoSlide = {
  badge: string;
  title: string;
  sub: string;
  theme: 'dark' | 'light';
};

export type BoardRecord = MarketingScheduleRecord & {
  demoVisual?: {
    mode: 'carousel' | 'video' | 'image';
    aspect: string;
    slides: DemoSlide[];
  };
};

export type AccountMeta = {
  displayName: string;
  handle: string;
  xHandle: string;
  avatar: string;
};

export const PLATFORM_SVGS: Record<string, string> = {
  Threads: `<svg viewBox="0 0 192 192" fill="currentColor"><path d="M141.537 88.988a66.667 66.667 0 0 0-2.518-1.143c-1.482-27.307-16.403-42.94-41.457-43.1h-.34c-14.986 0-27.449 6.396-35.12 18.036l13.779 9.452c5.73-8.695 14.724-10.548 21.348-10.548h.229c8.249.053 14.474 2.452 18.503 7.13 2.932 3.405 4.893 8.111 5.864 14.05-7.314-1.243-15.224-1.626-23.68-1.14-23.82 1.371-39.134 15.264-38.105 34.568.522 9.792 5.4 18.216 13.735 23.719 7.047 4.652 16.124 6.927 25.557 6.412 12.458-.683 22.231-5.436 29.049-14.127 5.178-6.6 8.453-15.153 9.899-25.93 5.937 3.583 10.337 8.298 12.767 13.966 4.132 9.635 4.373 25.468-8.546 38.376-11.319 11.308-24.925 16.2-45.488 16.351-22.809-.169-40.06-7.484-51.275-21.742C35.236 139.966 29.808 120.682 29.605 96c.203-24.682 5.63-43.966 16.133-57.317C56.954 24.425 74.204 17.11 97.013 16.94c22.975.17 40.526 7.52 52.171 21.847 5.71 7.026 10.015 15.86 12.853 26.162l16.147-4.308c-3.44-12.68-8.853-23.606-16.219-32.668C147.036 9.607 125.202.195 97.07 0h-.113C68.882.195 47.292 9.643 32.788 28.08 19.882 44.485 13.224 67.315 13.001 95.932L13 96v.067c.224 28.617 6.882 51.447 19.788 67.854C47.292 182.358 68.882 191.806 96.957 192h.113c24.96-.173 42.554-6.708 57.048-21.19 18.963-18.945 18.392-42.691 12.142-57.27-4.484-10.454-13.033-18.945-24.723-24.552Zm-43.096 40.519c-10.44.588-21.286-4.098-21.82-14.135-.397-7.442 5.296-15.746 22.461-16.735 1.966-.113 3.895-.169 5.79-.169 6.235 0 12.068.604 17.371 1.765-1.978 24.702-13.58 28.713-23.802 29.274Z"/></svg>`,
  Instagram: `<svg viewBox="0 0 24 24"><defs><radialGradient id="igGrad" r="150%" cx="30%" cy="107%"><stop stop-color="#fdf497" offset="0"/><stop stop-color="#fdf497" offset="0.05"/><stop stop-color="#fd5949" offset="0.45"/><stop stop-color="#d6249f" offset="0.6"/><stop stop-color="#285AEB" offset="0.9"/></radialGradient></defs><rect width="24" height="24" rx="6" fill="url(#igGrad)"/><path fill="#fff" d="M12 7.2a4.8 4.8 0 1 0 0 9.6 4.8 4.8 0 0 0 0-9.6Zm0 7.92a3.12 3.12 0 1 1 0-6.24 3.12 3.12 0 0 1 0 6.24ZM18.12 7.02a1.12 1.12 0 1 1-2.24 0 1.12 1.12 0 0 1 2.24 0Z"/><rect x="3.6" y="3.6" width="16.8" height="16.8" rx="4.6" fill="none" stroke="#fff" stroke-width="1.7"/></svg>`,
  YouTube: `<svg viewBox="0 0 24 24"><path fill="#FF0000" d="M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814z"/><path fill="#FFFFFF" d="M9.545 15.568V8.432L15.818 12l-6.273 3.568z"/></svg>`,
  'X (Twitter)': `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg>`,
  Facebook: `<svg viewBox="0 0 24 24"><path fill="#1877F2" d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/></svg>`,
  TikTok: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64 2.93 2.93 0 0 1 .88.13V9.4a6.84 6.84 0 0 0-1-.05A6.33 6.33 0 0 0 5 20.1a6.34 6.34 0 0 0 10.86-4.43v-7a8.16 8.16 0 0 0 4.77 1.52v-3.4a4.85 4.85 0 0 1-1-.1z"/></svg>`,
  小红书: `<svg viewBox="0 0 24 24"><rect width="24" height="24" rx="5.5" fill="#FF2442"/><g transform="translate(2, 2) scale(0.8333)"><path fill="#FFFFFF" d="M22.405 9.879c.002.016.01.02.07.019h.725a.797.797 0 0 0 .78-.972.794.794 0 0 0-.884-.618.795.795 0 0 0-.692.794c0 .101-.002.666.001.777zm-11.509 4.808c-.203.001-1.353.004-1.685.003a2.528 2.528 0 0 1-.766-.126.025.025 0 0 0-.03.014L7.7 16.127a.025.025 0 0 0 .01.032c.111.06.336.124.495.124.66.01 1.32.002 1.981 0 .01 0 .02-.006.023-.015l.712-1.545a.025.025 0 0 0-.024-.036z"/></g></svg>`,
  B站: `<svg viewBox="0 0 24 24" fill="#00A1D6"><path d="M17.813 4.653h.854c1.51.054 2.769.578 3.773 1.574 1.004.995 1.524 2.249 1.56 3.76v7.36c-.036 1.51-.556 2.769-1.56 3.773s-2.262 1.524-3.773 1.56H5.333c-1.51-.036-2.769-.556-3.773-1.56S.036 18.858 0 17.347v-7.36c.036-1.511.556-2.765 1.56-3.76 1.004-.996 2.262-1.52 3.773-1.574h.774l-1.174-1.12a1.234 1.234 0 0 1-.373-.906c0-.356.124-.658.373-.907l.027-.027c.267-.249.573-.373.92-.373.347 0 .653.124.92.373L9.653 4.44c.071.071.134.142.187.213h4.267a.836.836 0 0 1 .16-.213l2.853-2.747c.267-.249.573-.373.92-.373.347 0 .662.151.929.4.267.249.391.551.391.907 0 .355-.124.657-.373.906zM5.333 7.24c-.746.018-1.373.276-1.88.773-.506.498-.769 1.13-.786 1.894v7.52c.017.764.28 1.395.786 1.893.507.498 1.134.756 1.88.773h13.334c.746-.017 1.373-.275 1.88-.773.506-.498.769-1.129.786-1.893v-7.52c-.017-.765-.28-1.396-.786-1.894-.507-.497-1.134-.755-1.88-.773zM8 11.107c.373 0 .684.124.933.373.25.249.383.569.4.96v1.173c-.017.391-.15.711-.4.96-.249.25-.56.374-.933.374s-.684-.125-.933-.374c-.25-.249-.383-.569-.4-.96V12.44c0-.373.129-.689.386-.947.258-.257.574-.386.947-.386zm8 0c.373 0 .684.124.933.373.25.249.383.569.4.96v1.173c-.017.391-.15.711-.4.96-.249.25-.56.374-.933.374s-.684-.125-.933-.374c-.25-.249-.383-.569-.4-.96V12.44c.017-.391.15-.711.4-.96.249-.249.56-.373.933-.373Z"/></svg>`,
};

export function getPlatformSvg(name?: string): string {
  if (!name) return PLATFORM_SVGS.Threads;
  if (name.includes('小红书')) return PLATFORM_SVGS['小红书'];
  if (name.includes('B站')) return PLATFORM_SVGS['B站'];
  if (name.includes('抖音')) return PLATFORM_SVGS.TikTok;
  if (name.includes('Threads')) return PLATFORM_SVGS.Threads;
  if (name.includes('Instagram')) return PLATFORM_SVGS.Instagram;
  if (name.includes('YouTube')) return PLATFORM_SVGS.YouTube;
  if (name.includes('X')) return PLATFORM_SVGS['X (Twitter)'];
  if (name.includes('Facebook')) return PLATFORM_SVGS.Facebook;
  if (name.includes('TikTok')) return PLATFORM_SVGS.TikTok;
  return PLATFORM_SVGS.Threads;
}

export const ACCOUNT_META: Record<string, AccountMeta> = Object.fromEntries(
  yihuimindConfig.marketing.accounts.map((acc) => [
    acc.key,
    {
      displayName: acc.displayName,
      handle: acc.handle,
      xHandle: acc.xHandle,
      avatar: acc.avatar,
    },
  ]),
);

export const ACCOUNT_ALIASES: Record<string, string> = Object.fromEntries(
  yihuimindConfig.marketing.accounts.flatMap((acc) =>
    (acc.aliases ?? []).map((alias) => [alias, acc.key]),
  ),
);

const fallbackAccount: AccountMeta = yihuimindConfig.marketing.accounts[0] ?? {
  displayName: yihuimindConfig.brand.name,
  handle: '@yihuimind',
  xHandle: '@yihuimind',
  avatar: '/icon.svg',
};

export function getAccountMeta(account?: string): AccountMeta {
  if (!account) return fallbackAccount;
  return (
    ACCOUNT_META[account] ||
    ACCOUNT_META[ACCOUNT_ALIASES[account]] || {
      displayName: account,
      handle: account.startsWith('@') ? account : `@${account.toLowerCase().replace(/\s+/g, '_')}`,
      xHandle: account.startsWith('@') ? account : `@${account.toLowerCase().replace(/\s+/g, '_')}`,
      avatar: fallbackAccount.avatar,
    }
  );
}

const demoAccount1 = yihuimindConfig.marketing.accounts[0]?.key ?? 'Founder @alex_builds';
const demoAccount2 = yihuimindConfig.marketing.accounts[1]?.key ?? demoAccount1;
const demoAccount3 = yihuimindConfig.marketing.accounts[2]?.key ?? demoAccount1;

export const DEMO_RECORDS: BoardRecord[] = [
  {
    recordId: 'demo_launch_1',
    title: 'Introducing YihuiMind: Why we built an Agent-Native Personal Workspace',
    scheduledAt: Date.now() + 2 * 3600 * 1000,
    platforms: ['Threads', 'X (Twitter)'],
    language: '英文 (English)',
    account: demoAccount1,
    contentType: '图文 / 轮播图 (Carousel)',
    status: '已定时',
    bodyContent:
      'Most note apps are built for humans. Most CLI agents live in terminals with zero visual overview.\n\nSo we built YihuiMind — a local-first workspace where Markdown docs, weekly mainline boards, timelines, and MCP tools share one safe state layer.\n\n1. Optimistic locking & dry-run preview on every AI write\n2. Obsidian & Cursor compatible Markdown library\n3. Human-in-the-loop inbox for agent drafts & proposals',
    commentContent:
      'Open source under MIT. Run locally with Docker Compose in under 5 minutes:\nhttps://github.com/example/yihuimind',
    demoVisual: {
      mode: 'carousel',
      aspect: '4:5 图文轮播 · 3 页',
      slides: [
        {
          badge: '01 / ARCHITECTURE',
          title: 'Human Cockpit × Agent MCP',
          sub: 'One Markdown vault + PostgreSQL state + 20+ audited MCP tools',
          theme: 'light',
        },
        {
          badge: '02 / SAFETY',
          title: 'Preview, Lock & Undo Everything',
          sub: 'Optimistic versioning prevents agents from clobbering your plan',
          theme: 'dark',
        },
      ],
    },
  },
  {
    recordId: 'demo_launch_2',
    title: 'Acme Studio v2.4: Fast visual diffing for design tokens',
    scheduledAt: Date.now() + 26 * 3600 * 1000,
    platforms: ['X (Twitter)', 'Instagram'],
    language: '英文 (English)',
    account: demoAccount2,
    contentType: '短视频 / Reels / Shorts',
    status: '待定时 / 待发布',
    bodyContent:
      'Shipped Acme Studio v2.4 today!\n\nInspect spacing, typography, and color tokens side-by-side before merging UI PRs — zero Figma handoff drift.',
    commentContent: 'Try the interactive sandbox at https://acme.example.com/changelog',
    demoVisual: {
      mode: 'video',
      aspect: '16:9 产品演示 · 00:30',
      slides: [
        {
          badge: '▶ DEMO',
          title: 'Acme Studio v2.4 Visual Token Diff',
          sub: 'Catch typography and spacing drift in 3 seconds',
          theme: 'dark',
        },
      ],
    },
  },
  {
    recordId: 'demo_launch_3',
    title: 'Nova CLI v1.2 — zero-config MCP bridge for local workflows',
    scheduledAt: Date.now() + 50 * 3600 * 1000,
    platforms: ['Threads', 'YouTube'],
    language: '中英双语 (Bilingual)',
    account: demoAccount3,
    contentType: '长视频 (YouTube / B站)',
    status: '选题 / 待撰写',
    bodyContent:
      'How to connect Claude Code, Cursor, and Codex to one shared local workspace via stdio MCP in 90 seconds.',
    commentContent: 'Docs & starter template: https://nova.example.com/docs/mcp',
    demoVisual: {
      mode: 'image',
      aspect: '16:9 封面图',
      slides: [
        {
          badge: 'MCP GUIDE',
          title: 'Connect Any Coding Agent in 90 Seconds',
          sub: 'Standard stdio + Streamable HTTP MCP out of the box',
          theme: 'light',
        },
      ],
    },
  },
];

export const FILTER_PLATFORMS = [
  { id: 'ALL', label: '全部', svg: '' },
  { id: 'Threads', label: 'Threads', svg: PLATFORM_SVGS.Threads },
  { id: 'X (Twitter)', label: 'X', svg: PLATFORM_SVGS['X (Twitter)'] },
  { id: 'Instagram', label: 'Instagram', svg: PLATFORM_SVGS.Instagram },
  { id: 'TikTok', label: 'TikTok', svg: PLATFORM_SVGS.TikTok },
  { id: '小红书', label: '小红书', svg: PLATFORM_SVGS['小红书'] },
  { id: 'YouTube', label: 'YouTube', svg: PLATFORM_SVGS.YouTube },
  { id: 'Facebook', label: 'Facebook', svg: PLATFORM_SVGS.Facebook },
] as const;

export const KANBAN_STATUSES = ['编写中', '待发布', '发布完'] as const;
export type NormalizedStatus = (typeof KANBAN_STATUSES)[number];
