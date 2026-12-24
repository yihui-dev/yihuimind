#!/usr/bin/env node
/**
 * Reset the YihuiMind starter demo workspace (Acme Studio / Nova CLI) and initialize
 * a clean personal workspace tailored to your name, project, language, and timezone.
 *
 * Interactive:
 *   pnpm workspace:init
 *
 * Non-interactive (for scripts or AI agents):
 *   pnpm workspace:init --name "Alex's Mind" --project "My App" --slug my-app --timezone America/New_York --locale en --yes
 */
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import readline from 'node:readline/promises';
import { stdin as input, stdout as output } from 'node:process';

type InitOptions = {
  root: string;
  brandName?: string;
  projectName?: string;
  projectSlug?: string;
  timezone?: string;
  locale?: 'en' | 'zh';
  removeGuides: boolean;
  yes: boolean;
};

function slugify(value: string): string {
  const cleaned = value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'my-project';
}

function escapeTs(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

function todayInTimezone(timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function parseArgs(argv: string[]): InitOptions {
  const opts: InitOptions = {
    root: process.cwd(),
    removeGuides: false,
    yes: false,
  };
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      console.log(
        [
          'Usage: pnpm workspace:init [options]',
          '',
          'Options:',
          '  --name <string>       Workspace name (default: YihuiMind)',
          '  --project <string>    Your first project name (default: My Project)',
          '  --slug <string>       Project URL/folder slug (default: slugified project name)',
          '  --timezone <iana>     IANA timezone (default: system timezone or UTC)',
          '  --locale <en|zh>      Default UI language (en or zh)',
          '  --remove-guides       Also remove starter content/docs/yihuimind/ reference guides',
          '  --root <path>         Target YihuiMind repository root (default: cwd)',
          '  --yes, -y             Skip confirmation prompt',
        ].join('\n'),
      );
      process.exit(0);
    }
    if (arg === '--yes' || arg === '-y') opts.yes = true;
    else if (arg === '--remove-guides') opts.removeGuides = true;
    else if (arg === '--name') opts.brandName = argv[++i];
    else if (arg === '--project') opts.projectName = argv[++i];
    else if (arg === '--slug') opts.projectSlug = argv[++i];
    else if (arg === '--timezone') opts.timezone = argv[++i];
    else if (arg === '--locale')
      opts.locale = argv[++i]?.toLowerCase().startsWith('zh') ? 'zh' : 'en';
    else if (arg === '--root') opts.root = path.resolve(argv[++i] ?? process.cwd());
  }
  return opts;
}

async function promptMissing(opts: InitOptions) {
  const defaultTz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  if (opts.yes) {
    const brandName = (opts.brandName ?? 'YihuiMind').trim() || 'YihuiMind';
    const projectName = (opts.projectName ?? 'My Project').trim() || 'My Project';
    const projectSlug = slugify(opts.projectSlug ?? projectName);
    const timezone = (opts.timezone ?? defaultTz).trim() || 'UTC';
    const locale: 'en' | 'zh' = opts.locale ?? 'en';
    return { brandName, projectName, projectSlug, timezone, locale };
  }

  const rl = readline.createInterface({ input, output });
  try {
    console.log('\n🧠 YihuiMind Workspace Initializer');
    console.log(
      'This removes the Acme Studio / Nova CLI demo data and creates your clean workspace.\n',
    );

    const brandName =
      opts.brandName ?? ((await rl.question('Workspace name [YihuiMind]: ')).trim() || 'YihuiMind');
    const projectName =
      opts.projectName ??
      ((await rl.question('Your first project name [My Project]: ')).trim() || 'My Project');
    const defaultSlug = slugify(opts.projectSlug ?? projectName);
    const projectSlug =
      opts.projectSlug ??
      slugify((await rl.question(`Project folder slug [${defaultSlug}]: `)).trim() || defaultSlug);
    const timezone =
      opts.timezone ?? ((await rl.question(`IANA Timezone [${defaultTz}]: `)).trim() || defaultTz);
    const localeRaw =
      opts.locale ??
      ((await rl.question('Default UI language (en / zh) [en]: ')).trim().toLowerCase() || 'en');
    const locale: 'en' | 'zh' = localeRaw.startsWith('zh') ? 'zh' : 'en';

    const confirm = (
      await rl.question(
        `\nReset demo data and initialize "${brandName}" with project "${projectName}" (${projectSlug})? [y/N]: `,
      )
    )
      .trim()
      .toLowerCase();
    if (confirm !== 'y' && confirm !== 'yes') {
      console.log('Cancelled. No files were changed.');
      process.exit(0);
    }
    return { brandName, projectName, projectSlug, timezone, locale };
  } finally {
    rl.close();
  }
}

export async function runWorkspaceInit(rawOpts: InitOptions) {
  const { brandName, projectName, projectSlug, timezone, locale } = await promptMissing(rawOpts);
  const root = rawOpts.root;
  const today = todayInTimezone(timezone);
  const nowIso = new Date().toISOString();
  const isZh = locale === 'zh';

  // 1. Remove demo doc directories
  for (const demoDir of ['acme-studio', 'nova-cli', 'daily-planning']) {
    await fs.rm(path.join(root, 'content/docs', demoDir), { recursive: true, force: true });
  }
  if (rawOpts.removeGuides) {
    await fs.rm(path.join(root, 'content/docs/yihuimind'), { recursive: true, force: true });
  }

  // 2. Create user's first project doc folder
  const projectDocsDir = path.join(root, 'content/docs', projectSlug);
  await fs.mkdir(projectDocsDir, { recursive: true });
  await fs.writeFile(
    path.join(projectDocsDir, 'meta.json'),
    `${JSON.stringify({ title: projectName, pages: ['index'] }, null, 2)}\n`,
  );
  await fs.writeFile(
    path.join(projectDocsDir, 'index.md'),
    isZh
      ? `---
title: ${projectName} 项目主页
description: ${projectName} 的核心目标、文档目录与进展记录。
---

# ${projectName}

欢迎来到你的全新 YihuiMind 项目空间。

## 下一步建议

1. 打开左侧 **主线看板**（\`/board\`）安排本周 3 件最重要的事
2. 在本目录 \`content/docs/${projectSlug}/\` 写新文档，并用 \`pnpm doc:add\` 或 MCP \`register_document\` 入库
3. 把大视频、截图和营销素材放进已被 Git 忽略的 \`media/\` 目录
`
      : `---
title: ${projectName} Home
description: Core goals, architecture notes, and progress log for ${projectName}.
---

# ${projectName}

Welcome to your fresh YihuiMind project workspace.

## Suggested Next Steps

1. Open **Mainline Board** (\`/board\`) and schedule your top 3 priorities for this week
2. Add Markdown/MDX docs under \`content/docs/${projectSlug}/\` and register them via \`pnpm doc:add\` or MCP \`register_document\`
3. Drop large videos, screenshots, and marketing media into the Git-ignored \`media/\` folder
`,
  );

  // 3. Update content/docs/meta.json
  const hasGuides =
    !rawOpts.removeGuides && fsSync.existsSync(path.join(root, 'content/docs/yihuimind'));
  const docPages = hasGuides ? [projectSlug, 'yihuimind'] : [projectSlug];
  await fs.writeFile(
    path.join(root, 'content/docs/meta.json'),
    `${JSON.stringify({ title: isZh ? '文档库' : 'Knowledge Base', pages: docPages }, null, 2)}\n`,
  );

  // 4. Update yihuimind.config.ts cleanly
  const initials =
    projectName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase() ?? '')
      .join('') || 'MP';

  const configSource = `export type DashboardProjectConfig = {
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
  };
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
  const svg = \`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 80 80"><rect width="80" height="80" rx="20" fill="\${bg}"/><text x="40" y="50" text-anchor="middle" font-family="system-ui,-apple-system,sans-serif" font-size="28" font-weight="700" fill="\${fg}">\${initials}</text></svg>\`;
  return \`data:image/svg+xml;utf8,\${encodeURIComponent(svg)}\`;
}

export const yihuimindConfig: YihuiMindConfig = {
  brand: {
    name: '${escapeTs(brandName)}',
    shortName: '${escapeTs(brandName)}',
    tagline: 'Agent-Native Personal OS',
    description:
      'Local-first Agent-Native personal workspace: Markdown knowledge base, mainline task board, timeline, inbox approvals, and native MCP.',
    publicUrl: 'http://localhost:4400',
  },
  locale: {
    language: '${isZh ? 'zh-CN' : 'en-US'}',
    timezone: '${escapeTs(timezone)}',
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
        label: '${isZh ? '主线项目（Work）' : 'Mainline (Work)'}',
        shortLabel: '${isZh ? '主线项目 · Work' : 'Work'}',
      },
      personal: {
        label: '${isZh ? '个人项目（Personal）' : 'Personal'}',
        shortLabel: '${isZh ? '个人项目 · Personal' : 'Personal'}',
        keywords: ['Personal', 'Side Project', 'Blog', '个人', '内容', '博客'],
      },
    },
  },
  timeline: {
    projects: [
      {
        name: '${escapeTs(projectName)}',
        dotClass: 'bg-[#1B47FF]',
        chipBgClass: 'bg-blue-50 text-blue-700 border-blue-200',
      },
      {
        name: '${escapeTs(brandName)}',
        dotClass: 'bg-slate-600',
        chipBgClass: 'bg-slate-100 text-slate-700 border-slate-200',
      },
    ],
  },
  dashboard: {
    projects: [
      {
        key: '${escapeTs(projectSlug)}',
        label: '${escapeTs(projectName)}',
        domain: '${escapeTs(projectSlug)}.example.com',
        featured: true,
        logo: makeAvatarSvg('${escapeTs(initials)}', '#1B47FF'),
      },
    ],
  },
  marketing: {
    defaultProjectId: '${escapeTs(projectSlug)}',
    accounts: [
      {
        key: 'personal',
        displayName: '${escapeTs(brandName)}',
        handle: '@me',
        xHandle: '@me',
        avatar: makeAvatarSvg('${escapeTs(initials)}', '#18181b'),
        aliases: ['personal', '@me'],
      },
    ],
  },
};
`;
  await fs.writeFile(path.join(root, 'yihuimind.config.ts'), configSource);

  // 5. Reset src/data/* cleanly
  const guideDocs = hasGuides
    ? [
        {
          id: 'yihuimind-welcome',
          title: 'Welcome to YihuiMind',
          project: 'YihuiMind',
          type: 'Guide',
          href: '/docs/yihuimind',
          sourcePath: 'content/docs/yihuimind/index.md',
          createdAt: today,
          updatedAt: today,
          summary: 'YihuiMind workspace overview and core concepts.',
          tags: ['YihuiMind', 'Guide'],
          format: 'markdown',
          renderMode: 'document',
        },
        {
          id: 'yihuimind-quickstart',
          title: 'Quickstart Guide',
          project: 'YihuiMind',
          type: 'Guide',
          href: '/docs/yihuimind/quickstart',
          sourcePath: 'content/docs/yihuimind/quickstart.md',
          createdAt: today,
          updatedAt: today,
          summary: 'Local PGlite setup, PostgreSQL switch, and MCP connection.',
          tags: ['YihuiMind', 'Quickstart'],
          format: 'markdown',
          renderMode: 'document',
        },
        {
          id: 'yihuimind-x-bookmarks',
          title: 'X Bookmarks Sync',
          project: 'YihuiMind',
          type: 'Guide',
          href: '/docs/yihuimind/x-bookmarks',
          sourcePath: 'content/docs/yihuimind/x-bookmarks.md',
          createdAt: today,
          updatedAt: today,
          summary: 'Install the browser extension and sync your X bookmarks locally.',
          tags: ['YihuiMind', 'X'],
          format: 'markdown',
          renderMode: 'document',
        },
      ]
    : [];

  const documents = [
    {
      id: `${projectSlug}-home`,
      title: isZh ? `${projectName} 项目主页` : `${projectName} Home`,
      project: projectName,
      type: 'Overview',
      href: `/docs/${projectSlug}`,
      sourcePath: `content/docs/${projectSlug}/index.md`,
      createdAt: today,
      updatedAt: today,
      summary: isZh
        ? `${projectName} 核心目标与文档入口。`
        : `Core goals and docs index for ${projectName}.`,
      tags: [projectName],
      format: 'markdown',
      renderMode: 'document',
      fixed: 1,
    },
    ...guideDocs,
  ];

  const docsProjects = [
    {
      id: projectSlug,
      title: projectName,
      href: `/docs/${projectSlug}`,
      accent: 'blue',
      emoji: '🚀',
      sidebarItems: [{ name: isZh ? '项目主页' : 'Home', url: `/docs/${projectSlug}` }],
    },
    ...(hasGuides
      ? [
          {
            id: 'yihuimind',
            title: 'YihuiMind',
            href: '/docs/yihuimind',
            accent: 'yellow',
            emoji: '🧠',
            sidebarItems: [
              { name: 'Welcome to YihuiMind', url: '/docs/yihuimind' },
              { name: 'Quickstart', url: '/docs/yihuimind/quickstart' },
              { name: 'Architecture', url: '/docs/yihuimind/architecture' },
              { name: 'MCP Protocol', url: '/docs/yihuimind/mcp-protocol' },
              { name: 'X Bookmarks', url: '/docs/yihuimind/x-bookmarks' },
            ],
          },
        ]
      : []),
  ];

  const homeDirectory = {
    recentProjects: [
      {
        id: projectSlug,
        title: projectName,
        description: isZh
          ? `${projectName} 核心工作区与文档沉淀。`
          : `Primary workspace and knowledge base for ${projectName}.`,
        href: `/docs/${projectSlug}`,
        docsHref: `/docs/${projectSlug}`,
        outputsHref: `/docs?project=${encodeURIComponent(projectName)}`,
        accent: 'blue',
        emoji: '🚀',
        updatedAt: today,
        archived: false,
        previewDocs: [isZh ? `${projectName} 项目主页` : `${projectName} Home`],
      },
      ...(hasGuides
        ? [
            {
              id: 'yihuimind',
              title: 'YihuiMind',
              description: isZh
                ? 'YihuiMind 使用指南、架构说明与 MCP 协议文档。'
                : 'YihuiMind guides, architecture, and MCP protocol reference.',
              href: '/docs/yihuimind',
              docsHref: '/docs/yihuimind',
              outputsHref: '/docs?project=YihuiMind',
              accent: 'yellow',
              emoji: '🧠',
              updatedAt: today,
              archived: false,
              previewDocs: ['Welcome to YihuiMind', 'Quickstart'],
            },
          ]
        : []),
    ],
  };

  const starterTasks = [
    {
      id: `init-task-1`,
      taskDate: today,
      title: isZh
        ? `【${projectName}】梳理本周最核心的 3 个目标`
        : `[${projectName}] Define top 3 goals for this week`,
      projectTag: projectName,
      scope: 'company',
      status: 'todo',
      sortOrder: 0,
    },
    {
      id: `init-task-2`,
      taskDate: today,
      title: isZh
        ? '运行 pnpm mcp:print-config 接入 Claude Code / Cursor / Codex'
        : 'Run pnpm mcp:print-config to connect Claude Code / Cursor / Codex',
      projectTag: brandName,
      scope: 'personal',
      status: 'todo',
      sortOrder: 1,
    },
  ];

  await fs.writeFile(
    path.join(root, 'src/data/documents.json'),
    `${JSON.stringify(documents, null, 2)}\n`,
  );
  await fs.writeFile(
    path.join(root, 'src/data/docs-projects.json'),
    `${JSON.stringify(docsProjects, null, 2)}\n`,
  );
  await fs.writeFile(
    path.join(root, 'src/data/home-directory.json'),
    `${JSON.stringify(homeDirectory, null, 2)}\n`,
  );
  await fs.writeFile(
    path.join(root, 'src/data/mainline-tasks-seed.json'),
    `${JSON.stringify(starterTasks, null, 2)}\n`,
  );
  await fs.writeFile(
    path.join(root, 'src/data/timeline/entries.json'),
    `${JSON.stringify(
      {
        version: 1,
        updatedAt: nowIso,
        entries: [
          {
            id: `init-welcome-${today}`,
            date: today,
            time: '09:00',
            project: brandName,
            category: 'milestone',
            title: isZh
              ? `初始化全新 ${brandName} 工作台`
              : `Initialized fresh ${brandName} workspace`,
            summary: isZh
              ? `已创建首个项目「${projectName}」，准备开始与 AI Agent 协作。`
              : `Created first project "${projectName}" and ready to collaborate with AI agents.`,
            tags: ['setup'],
          },
        ],
      },
      null,
      2,
    )}\n`,
  );

  await fs.writeFile(
    path.join(root, 'src/data/inbox/actions.json'),
    `${JSON.stringify({ updatedAt: nowIso, optimizationActions: [] }, null, 2)}\n`,
  );
  await fs.writeFile(
    path.join(root, 'src/data/inbox/drafts.json'),
    `${JSON.stringify({ generatedAt: nowIso, drafts: [] }, null, 2)}\n`,
  );
  await fs.writeFile(
    path.join(root, 'src/data/inbox/signals.json'),
    `${JSON.stringify({ syncedAt: nowIso, p0Alerts: [] }, null, 2)}\n`,
  );
  await fs.writeFile(
    path.join(root, 'src/data/inbox/threads.json'),
    `${JSON.stringify({ updatedAt: nowIso, threads: [] }, null, 2)}\n`,
  );
  await fs.writeFile(
    path.join(root, 'src/data/marketing/schedule.json'),
    `${JSON.stringify({ updatedAt: nowIso, records: [] }, null, 2)}\n`,
  );
  await fs.writeFile(
    path.join(root, 'src/data/metrics/manifest.json'),
    `${JSON.stringify({ updatedAt: nowIso, sources: {} }, null, 2)}\n`,
  );

  // Clean demo metric & action fixtures
  for (const demoKey of ['acme-studio', 'nova-cli']) {
    await fs.rm(path.join(root, 'src/data/metrics', demoKey), { recursive: true, force: true });
    await fs.rm(path.join(root, 'src/data/marketing-actions', `${demoKey}.json`), { force: true });
  }

  // 6. Reset local PGlite data dir so next `pnpm dev` cleanly re-bootstraps
  const localPgDir = path.join(root, '.yihuimind-data/pgdata');
  if (fsSync.existsSync(localPgDir)) {
    await fs.rm(localPgDir, { recursive: true, force: true });
  }

  console.log(`\n✅ Workspace "${brandName}" initialized!`);
  console.log(`   - First project: ${projectName} (content/docs/${projectSlug}/index.md)`);
  console.log(`   - Locale / Timezone: ${locale} / ${timezone}`);
  console.log(`   - Next steps:`);
  console.log(
    `       1. pnpm dev                # Start your fresh workspace on http://localhost:4400`,
  );
  console.log(
    `       2. pnpm mcp:print-config   # Print ready-to-paste MCP config for Claude / Cursor / Codex\n`,
  );
}

if (process.argv[1] === import.meta.filename) {
  runWorkspaceInit(parseArgs(process.argv.slice(2))).catch((err) => {
    console.error('[workspace:init] Failed:', err instanceof Error ? err.message : String(err));
    process.exitCode = 1;
  });
}
