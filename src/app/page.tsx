import Link from 'next/link';

import { HomeCockpitStrip } from '@/components/home-cockpit-strip';
import {
  HomeProjectDirectory,
  HomeProjectSidebar,
  type HomeProject,
} from '@/components/home-projects';
import { RuntimeRefresh } from '@/components/runtime-refresh';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { WorkspaceShell } from '@/components/workspace-shell';
import { getEnabledModules, yihuimindConfig } from '@/lib/config';
import { formatDisplayDate } from '@/lib/date-format';
import { pick } from '@/lib/i18n';
import { getRequestLocale } from '@/lib/i18n-server';
import { readInboxSnapshot } from '@/lib/inbox-store';
import { isFixedDocument } from '@/lib/library';
import { readP0Pulse } from '@/lib/p0-pulse';
import { serverActor } from '@/lib/platform/http';
import { service } from '@/lib/platform/service';

export const dynamic = 'force-dynamic';
export async function generateMetadata() {
  const locale = await getRequestLocale();
  return {
    title: pick(
      locale,
      `首页 | ${yihuimindConfig.brand.name}`,
      `Home | ${yihuimindConfig.brand.name}`,
    ),
  };
}

type HomeDocument = {
  id: string;
  title: string;
  href: string;
  project: string;
  type: string;
  updatedAt: string;
  createdAt: string;
  fixed?: boolean | number;
};

export default async function HomePage() {
  const [actor, locale] = await Promise.all([serverActor(), getRequestLocale()]);
  const t = <T,>(zh: T, en: T) => pick(locale, zh, en);
  const modules = getEnabledModules();
  const [home, inbox, p0Pulse] = await Promise.all([
    service('get_home', {}, actor),
    modules.inbox
      ? readInboxSnapshot()
      : Promise.resolve({
          counts: {
            pendingP0: 0,
            pendingActions: 0,
            pendingDrafts: 0,
            activeThreads: 0,
            totalActionable: 0,
          },
          activeThreads: [],
        }),
    modules.dashboard ? readP0Pulse() : Promise.resolve({ latestDate: null, projects: [] }),
  ]);
  const recentProjects = home.projects as HomeProject[];
  const recentDocs = home.documents as HomeDocument[];
  const summary = home.summary ?? {};

  return (
    <WorkspaceShell
      active="home"
      title={t('首页', 'Home')}
      action={
        <Button render={<Link href="/docs" />} size="default" variant="outline">
          {t('打开文档库', 'Open Docs')}
        </Button>
      }
      sidebar={<HomeProjectSidebar projects={recentProjects} />}
    >
      <RuntimeRefresh />

      <HomeCockpitStrip
        locale={locale}
        metrics={{
          todayTodo: Number(summary.todayTodo ?? 0),
          todayDone: Number(summary.todayDone ?? 0),
          todayDeliveries: Number(summary.todayDeliveries ?? 0),
          pendingReview: Number(summary.pendingReview ?? 0),
          pendingP0: inbox.counts.pendingP0,
          pendingActions: inbox.counts.pendingActions,
          pendingDrafts: inbox.counts.pendingDrafts,
          activeThreads: inbox.counts.activeThreads,
          latestThreadTitle: inbox.activeThreads[0]?.title,
          p0Pulse,
          modules: {
            dashboard: modules.dashboard,
            marketing: modules.marketing,
            inbox: modules.inbox,
          },
        }}
      />

      <section className="hub-section hub-section-first" aria-labelledby="recent-docs-title">
        <div className="hub-section-header">
          <h2 id="recent-docs-title">{t('近期文档', 'Recent Documents')}</h2>
          <Button render={<Link href="/docs" />} size="sm" variant="ghost">
            {t('查看全部', 'View all')}
          </Button>
        </div>

        <div className="hub-doc-strip">
          {recentDocs.map((doc, index) => {
            const pinned = isFixedDocument(doc);
            const updatedLabel = formatDisplayDate(doc.updatedAt, locale);

            return (
              <Card
                key={doc.id}
                render={<Link href={doc.href} />}
                className={`group flex min-h-[142px] flex-col justify-between gap-2.5 rounded-xl p-3.5 transition-[transform,border-color,box-shadow] duration-150 hover:-translate-y-0.5 hover:border-foreground/18 hover:shadow-md/5 ${
                  pinned ? 'border-foreground/20' : ''
                }`}
              >
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-1.5">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <Badge
                        className="font-mono text-[11px] tabular-nums"
                        size="sm"
                        variant="secondary"
                      >
                        {String(index + 1).padStart(2, '0')}
                      </Badge>
                      {doc.type ? (
                        <Badge
                          className="max-w-[116px] truncate text-[11px] text-muted-foreground"
                          size="sm"
                          variant="outline"
                        >
                          {doc.type}
                        </Badge>
                      ) : null}
                    </div>
                    {pinned ? (
                      <Badge size="sm" variant="default">
                        {t('置顶', 'Pinned')}
                      </Badge>
                    ) : null}
                  </div>

                  <strong className="line-clamp-2 font-semibold text-[14px] text-foreground leading-[1.38] group-hover:text-foreground">
                    {doc.title}
                  </strong>
                </div>

                <div className="mt-auto flex items-center justify-between gap-2 border-border/60 border-t pt-2 text-[11.5px] text-muted-foreground">
                  <span className="truncate font-medium text-foreground/78">{doc.project}</span>
                  <time className="shrink-0 tabular-nums" dateTime={doc.updatedAt}>
                    {updatedLabel}
                  </time>
                </div>
              </Card>
            );
          })}
        </div>
      </section>

      <HomeProjectDirectory projects={recentProjects} />
    </WorkspaceShell>
  );
}
