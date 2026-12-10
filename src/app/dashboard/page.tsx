import { ProjectDashboard } from '@/components/project-dashboard/project-dashboard';
import { WorkspaceShell } from '@/components/workspace-shell';
import { pick } from '@/lib/i18n';
import { getRequestLocale } from '@/lib/i18n-server';
import { getDashboardData } from '@/lib/metrics';

export async function generateMetadata() {
  const locale = await getRequestLocale();
  return { title: pick(locale, '项目看板', 'Metrics Dashboard') };
}

export const dynamic = 'force-dynamic';

export default async function DashboardPage() {
  const data = await getDashboardData();

  return (
    // 页头隐藏：看板自己有一条固定的项目 / 时间范围工具条，再叠一个大标题会把首屏
    // 的图表挤下去。
    <WorkspaceShell active="dashboard" hideHeader>
      <ProjectDashboard data={data} />
    </WorkspaceShell>
  );
}
