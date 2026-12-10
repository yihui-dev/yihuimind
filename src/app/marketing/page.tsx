import { HomeProjectSidebar, type HomeProject } from '@/components/home-projects';
import { toDateStr } from '@/components/marketing-board/board-helpers';
import { MarketingBoard } from '@/components/marketing-board/marketing-board';
import { WorkspaceShell } from '@/components/workspace-shell';
import { pick } from '@/lib/i18n';
import { getRequestLocale } from '@/lib/i18n-server';
import { isLocalRevealEnabled } from '@/lib/local-reveal';
import { readMarketingScheduleDataset } from '@/lib/marketing-schedule';
import { serverActor } from '@/lib/platform/http';
import { service } from '@/lib/platform/service';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  const locale = await getRequestLocale();
  return {
    title: pick(locale, '营销看板', 'Marketing Board'),
    description: pick(
      locale,
      '社媒内容排期与高保真卡片预览看板。',
      'Multi-platform content schedule and card previews.',
    ),
  };
}

export default async function MarketingPage() {
  const actor = await serverActor();
  const localRevealAvailable = isLocalRevealEnabled(actor);
  const [initialData, home] = await Promise.all([
    readMarketingScheduleDataset(actor),
    service('get_home', {}, actor),
  ]);
  const recentProjects = (home.projects ?? []) as HomeProject[];

  return (
    <WorkspaceShell
      active="marketing"
      hideHeader
      sidebar={<HomeProjectSidebar projects={recentProjects} />}
    >
      <MarketingBoard
        initialData={initialData}
        initialDateStr={toDateStr(new Date())}
        localRevealAvailable={localRevealAvailable}
      />
    </WorkspaceShell>
  );
}
