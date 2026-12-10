import { HomeProjectSidebar, type HomeProject } from '@/components/home-projects';
import { TimelineWorkspace } from '@/components/timeline/timeline-workspace';
import { WorkspaceShell } from '@/components/workspace-shell';
import { pick } from '@/lib/i18n';
import { getRequestLocale } from '@/lib/i18n-server';
import { serverActor } from '@/lib/platform/http';
import { service } from '@/lib/platform/service';
import { readTimelineStore } from '@/lib/timeline-store';
import { getShanghaiTodayDateStr, isValidDateStr } from '@/lib/timeline-types';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  const locale = await getRequestLocale();
  return {
    title: pick(locale, '时间线', 'Timeline'),
    description: pick(
      locale,
      '按日历和项目查看每天的工作进展、发版节点与奇思妙想。',
      'Chronological log of releases, milestones, and agent trails.',
    ),
  };
}

export default async function TimelinePage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string }>;
}) {
  const actor = await serverActor();
  const [store, home, params] = await Promise.all([
    readTimelineStore(),
    service('get_home', {}, actor),
    searchParams,
  ]);
  const recentProjects = (home.projects ?? []) as HomeProject[];
  const todayStr = getShanghaiTodayDateStr();
  const initialDateStr = isValidDateStr(params.date) ? params.date : todayStr;

  return (
    <WorkspaceShell
      active="timeline"
      hideHeader
      sidebar={<HomeProjectSidebar projects={recentProjects} />}
    >
      <TimelineWorkspace
        initialEntries={store.entries}
        initialDateStr={initialDateStr}
        todayStr={todayStr}
      />
    </WorkspaceShell>
  );
}
