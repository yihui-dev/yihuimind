export type DashboardProjectConfig = {
  key: string;
  label: string;
  domain: string;
  featured?: boolean;
  logo?: string;
};

export type MarketingAccountConfig = {
  key: string;
  displayName: string;
  handle: string;
  xHandle: string;
  avatar: string;
  aliases?: string[];
};

export type TimelineProjectPreset = {
  name: string;
  dotClass: string;
  chipBgClass: string;
};

export type TimelineCategoryConfig = {
  id: 'release' | 'dev' | 'marketing' | 'content' | 'ops' | 'idea' | 'milestone';
  label: string;
  badgeVariant: 'success' | 'info' | 'warning' | 'secondary' | 'outline' | 'default';
};

export type SkillsConfig = {
  /** Optional entry/router skill ID highlighted at the top of /skills */
  entrySkillId?: string;
  entryPromptHint?: string;
  entryDescription?: string;
};

export type BoardScopeConfig = {
  company: {
    label: string;
    shortLabel: string;
  };
  personal: {
    label: string;
    shortLabel: string;
    keywords: string[];
  };
};

export type YihuiMindConfig = {
  brand: {
    name: string;
    shortName: string;
    tagline: string;
    description: string;
    publicUrl: string;
  };
  locale: {
    language: string;
    timezone: string;
  };
  modules: {
    inbox: boolean;
    skills: boolean;
    marketing: boolean;
    dashboard: boolean;
    /** X (Twitter) bookmark archive synced by extensions/x-bookmarks. Defaults to true. */
    xBookmarks?: boolean;
  };
  xBookmarks?: {
    /** Extra X handles allowed to merge into the library. The first synced account is bound automatically. */
    accounts?: string[];
  };
  board: {
    scopes: BoardScopeConfig;
  };
  timeline: {
    projects: TimelineProjectPreset[];
    categories?: TimelineCategoryConfig[];
  };
  skills?: SkillsConfig;
  dashboard: {
    projects: DashboardProjectConfig[];
  };
  marketing: {
    defaultProjectId: string;
    externalBoardUrl?: string;
    externalBoardLabel?: string;
    accounts: MarketingAccountConfig[];
  };
};

function makeAvatarSvg(initials: string, bg: string, fg = '#ffffff'): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" rx="20" fill="${bg}"/><text x="40" y="50" text-anchor="middle" font-family="system-ui,-apple-system,sans-serif" font-size="28" font-weight="700" fill="${fg}">${initials}</text></svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

/**
 * YihuiMind central workspace configuration.
 * Customize brand, enabled modules, board scopes, timeline presets,
 * tracked dashboard projects, and marketing accounts in one place.
 */
export const yihuimindConfig: YihuiMindConfig = {
  brand: {
    name: 'YihuiMind',
    shortName: 'YihuiMind',
    tagline: 'Agent-Native Personal OS',
    description:
      'Local-first Agent-Native personal workspace: Markdown knowledge base, mainline task board, timeline, inbox approvals, and native MCP.',
    publicUrl: 'http://localhost:4400',
  },
  locale: {
    language: 'zh-CN',
    timezone: 'Asia/Shanghai',
  },
  modules: {
    inbox: true,
    skills: true,
    marketing: true,
    dashboard: true,
    xBookmarks: true,
  },
  xBookmarks: {
    accounts: [],
  },
  board: {
    scopes: {
      company: {
        label: '主线项目（Work）',
        shortLabel: '主线项目 · Work',
      },
      personal: {
        label: '个人项目（Personal）',
        shortLabel: '个人项目 · Personal',
        keywords: ['个人', '内容', '博客', '教程', '课程', '播客', 'Side Project', 'Personal'],
      },
    },
  },
  timeline: {
    projects: [
      {
        name: 'Acme Studio',
        dotClass: 'bg-blue-500',
        chipBgClass: 'bg-blue-500/8 text-blue-700 dark:text-blue-300',
      },
      {
        name: 'Nova CLI',
        dotClass: 'bg-emerald-500',
        chipBgClass: 'bg-emerald-500/8 text-emerald-700 dark:text-emerald-300',
      },
      {
        name: 'YihuiMind',
        dotClass: 'bg-neutral-800 dark:bg-neutral-200',
        chipBgClass: 'bg-foreground/8 text-foreground',
      },
      {
        name: '内容与写作',
        dotClass: 'bg-amber-500',
        chipBgClass: 'bg-amber-500/10 text-amber-800 dark:text-amber-300',
      },
      {
        name: '日常运营',
        dotClass: 'bg-slate-400',
        chipBgClass: 'bg-slate-500/10 text-slate-700 dark:text-slate-300',
      },
      {
        name: '奇思妙想',
        dotClass: 'bg-rose-500',
        chipBgClass: 'bg-rose-500/8 text-rose-700 dark:text-rose-300',
      },
    ],
    categories: [
      { id: 'release', label: '上线发布', badgeVariant: 'success' },
      { id: 'dev', label: '产品开发', badgeVariant: 'info' },
      { id: 'marketing', label: '营销分发', badgeVariant: 'warning' },
      { id: 'content', label: '内容创作', badgeVariant: 'outline' },
      { id: 'ops', label: '日常运营', badgeVariant: 'secondary' },
      { id: 'idea', label: '奇思妙想', badgeVariant: 'outline' },
      { id: 'milestone', label: '节点复盘', badgeVariant: 'default' },
    ],
  },
  skills: {
    entrySkillId: 'weekly-review',
    entryPromptHint: '入口 Skill',
    entryDescription:
      '在 yihuimind.config.ts 中配置你的高频入口工作流，一键复制给任意 AI Agent 执行。',
  },
  dashboard: {
    projects: [
      {
        key: 'acme-studio',
        label: 'Acme Studio',
        domain: 'acme.example.com',
        featured: true,
        logo: makeAvatarSvg('AS', '#2563eb'),
      },
      {
        key: 'nova-cli',
        label: 'Nova CLI',
        domain: 'nova.example.com',
        featured: true,
        logo: makeAvatarSvg('NC', '#059669'),
      },
    ],
  },
  marketing: {
    defaultProjectId: 'acme-studio',
    accounts: [
      {
        key: 'Founder @alex_builds',
        displayName: 'Alex · Indie Builder',
        handle: '@alex_builds',
        xHandle: '@alex_builds',
        avatar: makeAvatarSvg('AB', '#18181b'),
        aliases: ['@alex_builds'],
      },
      {
        key: 'Acme Studio @acme_studio',
        displayName: 'Acme Studio',
        handle: '@acme_studio',
        xHandle: '@acme_studio',
        avatar: makeAvatarSvg('AS', '#2563eb'),
        aliases: ['@acme_studio'],
      },
      {
        key: 'Nova CLI @nova_cli',
        displayName: 'Nova CLI',
        handle: '@nova_cli',
        xHandle: '@nova_cli',
        avatar: makeAvatarSvg('NC', '#059669'),
        aliases: ['@nova_cli'],
      },
    ],
  },
};
