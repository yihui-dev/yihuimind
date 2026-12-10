import { HomeProjectSidebar, type HomeProject } from '@/components/home-projects';
import { MainlineBoard } from '@/components/mainline-board/mainline-board';
import { WorkspaceShell } from '@/components/workspace-shell';
import { pick } from '@/lib/i18n';
import { getRequestLocale } from '@/lib/i18n-server';
import {
  getShanghaiTodayStr,
  getWeekMondayStr,
  isValidDateStr,
  shiftDateStr,
  type MainlineTask,
} from '@/lib/mainline-board';
import { resolveWeeklyPlanHref } from '@/lib/mainline-board-server';
import { serverActor } from '@/lib/platform/http';
import { service } from '@/lib/platform/service';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  const locale = await getRequestLocale();
  return {
    title: pick(locale, '主线看板', 'Mainline Board'),
    description: pick(
      locale,
      '周一至周日极简每日主线看板。',
      'Clean Monday–Sunday mainline task board.',
    ),
  };
}

export default async function BoardPage({
  searchParams,
}: {
  searchParams: Promise<{ week?: string }>;
}) {
  const actor = await serverActor();
  const params = await searchParams;
  const todayStr = getShanghaiTodayStr();
  const anchorDate = isValidDateStr(params.week) ? params.week : todayStr;
  const weekStart = getWeekMondayStr(anchorDate);
  const weekEnd = shiftDateStr(weekStart, 6);
  const currentWeekStart = getWeekMondayStr(todayStr);

  const [tasksResult, home, weeklyPlanHref] = await Promise.all([
    service('list_mainline_tasks', { from: weekStart, to: weekEnd }, actor),
    service('get_home', {}, actor),
    resolveWeeklyPlanHref(weekStart),
  ]);

  const recentProjects = (home.projects ?? []) as HomeProject[];
  const initialTasks = (tasksResult.items ?? []) as MainlineTask[];

  return (
    <WorkspaceShell
      active="board"
      hideHeader
      sidebar={<HomeProjectSidebar projects={recentProjects} />}
    >
      <MainlineBoard
        initialTasks={initialTasks}
        initialOverdueCount={Number(tasksResult.overdueCount ?? 0)}
        initialWeekStart={weekStart}
        currentWeekStart={currentWeekStart}
        todayStr={todayStr}
        initialWeeklyPlanHref={weeklyPlanHref}
      />
    </WorkspaceShell>
  );
}
