import { RuntimeRefresh } from '@/components/runtime-refresh';
import Link from 'next/link';

import {
  DocumentDirectory,
  type DirectoryDocument,
  type ProjectAccent,
} from '@/components/document-directory';
import { HomeProjectSidebar, type HomeProject } from '@/components/home-projects';
import { Button } from '@/components/ui/button';
import { WorkspaceShell } from '@/components/workspace-shell';
import { pick } from '@/lib/i18n';
import { getRequestLocale } from '@/lib/i18n-server';
import { service } from '@/lib/platform/service';
import { serverActor } from '@/lib/platform/http';
import {
  compareRecentDocuments,
  getDocumentFormat,
  isFixedDocument,
  type LibraryDocument,
} from '@/lib/library';
export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  const locale = await getRequestLocale();
  return {
    title: pick(locale, '文档库', 'Knowledge Base'),
    description: pick(
      locale,
      '按最近更新时间浏览所有项目文件。',
      'Browse all workspace documents and files.',
    ),
  };
}

type ProjectVisualMeta = {
  href?: string;
  logo?: string;
  emoji?: string;
  accent: ProjectAccent;
};

const fallbackProjectMeta: Record<string, ProjectVisualMeta> = {};

const accentCycle: ProjectAccent[] = ['blue', 'green', 'pink', 'yellow'];

function hashAccent(name: string): ProjectAccent {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) >>> 0;
  }
  return accentCycle[hash % accentCycle.length];
}

export default async function DocumentsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [params, actor, locale] = await Promise.all([
    searchParams,
    serverActor(),
    getRequestLocale(),
  ]);
  const t = <T,>(zh: T, en: T) => pick(locale, zh, en);
  const page = Math.max(1, Number(params.page) || 1);
  const [home, result] = await Promise.all([
    service('get_home', {}, actor),
    service(
      'list_documents',
      {
        page,
        pageSize: 60,
        project: typeof params.project === 'string' ? params.project : undefined,
        q: typeof params.q === 'string' ? params.q : undefined,
        category: typeof params.category === 'string' ? params.category : undefined,
        activity: typeof params.activity === 'string' ? params.activity : undefined,
      },
      actor,
    ),
  ]);
  const recentProjects = home.projects as HomeProject[];
  const visibleLibraryDocs = result.items as LibraryDocument[];
  const projectMetaByTitle = new Map<string, ProjectVisualMeta>();
  for (const project of recentProjects) {
    const fallback = fallbackProjectMeta[project.title];
    projectMetaByTitle.set(project.title, {
      href: project.href,
      logo: project.logo ?? fallback?.logo,
      emoji: project.emoji ?? fallback?.emoji,
      accent: project.accent,
    });
  }
  for (const [title, meta] of Object.entries(fallbackProjectMeta)) {
    if (!projectMetaByTitle.has(title)) {
      projectMetaByTitle.set(title, meta);
    }
  }

  const sortedDocuments: DirectoryDocument[] = visibleLibraryDocs
    .toSorted(compareRecentDocuments)
    .map((document) => {
      const meta = projectMetaByTitle.get(document.project);
      return {
        id: document.id,
        title: document.title,
        project: document.project,
        projectHref: meta?.href,
        projectLogo: meta?.logo,
        projectEmoji: meta?.emoji,
        projectAccent: meta?.accent ?? hashAccent(document.project),
        type: document.type,
        href: document.href,
        summary: document.summary,
        format: getDocumentFormat(document),
        createdAt: document.createdAt,
        updatedAt: document.updatedAt,
        fixed: isFixedDocument(document),
      };
    });

  return (
    <WorkspaceShell
      active="docs"
      title={t('文档库', 'Knowledge Base')}
      action={
        <Button render={<Link href="/" />} variant="outline">
          {t('返回首页', 'Back to Home')}
        </Button>
      }
      sidebar={<HomeProjectSidebar projects={recentProjects} />}
    >
      <RuntimeRefresh />
      <DocumentDirectory
        documents={sortedDocuments}
        pagination={{
          page,
          pageSize: 60,
          total: result.total,
          projects: recentProjects.map((item) => ({ id: item.id, title: item.title })),
        }}
      />
    </WorkspaceShell>
  );
}
