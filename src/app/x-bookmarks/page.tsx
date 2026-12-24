import fs from 'node:fs';
import path from 'node:path';

import { notFound } from 'next/navigation';

import { HomeProjectSidebar, type HomeProject } from '@/components/home-projects';
import { WorkspaceShell } from '@/components/workspace-shell';
import {
  XBookmarksWorkspace,
  type XBookmarksInitialPreview,
} from '@/components/x-bookmarks/x-bookmarks-workspace';
import { getEnabledModules } from '@/lib/config';
import { pick } from '@/lib/i18n';
import { getRequestLocale } from '@/lib/i18n-server';
import { serverActor } from '@/lib/platform/http';
import { service } from '@/lib/platform/service';
import { readBookmarkInitialPreview } from '@/lib/x-bookmarks-store';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  const locale = await getRequestLocale();
  return {
    title: pick(locale, 'X 收藏', 'X Bookmarks'),
    description: pick(
      locale,
      '用浏览器插件同步到本机的 X 收藏库，支持全文检索、内容筛选与配图预览。',
      'Your X bookmarks, synced locally by the browser extension and searchable offline.',
    ),
  };
}

// The guide ships with the starter docs, which `workspace:init --remove-guides` may delete.
function resolveGuideHref() {
  const guide = path.join(process.cwd(), 'content/docs/yihuimind/x-bookmarks.md');
  return fs.existsSync(/* turbopackIgnore: true */ guide)
    ? '/docs/yihuimind/x-bookmarks'
    : 'https://github.com/yihui-dev/yihuimind/tree/main/extensions/x-bookmarks#readme';
}

async function readInitialPreview(): Promise<XBookmarksInitialPreview> {
  try {
    return await readBookmarkInitialPreview();
  } catch {
    return {
      total: 0,
      accounts: [],
      runs: [],
      unavailableCount: 0,
      previewItems: [],
    };
  }
}

export default async function XBookmarksPage() {
  if (!getEnabledModules().xBookmarks) notFound();
  const actor = await serverActor();
  const [initialPreview, home] = await Promise.all([
    readInitialPreview(),
    service('get_home', {}, actor),
  ]);
  const recentProjects = (home.projects ?? []) as HomeProject[];

  return (
    <WorkspaceShell
      active="x-bookmarks"
      hideHeader
      sidebar={<HomeProjectSidebar projects={recentProjects} />}
    >
      <XBookmarksWorkspace initialPreview={initialPreview} guideHref={resolveGuideHref()} />
    </WorkspaceShell>
  );
}
