import Link from 'next/link';

import { HomeProjectSidebar, type HomeProject } from '@/components/home-projects';
import { InboxWorkspace } from '@/components/inbox/inbox-workspace';
import { RuntimeRefresh } from '@/components/runtime-refresh';
import { Button } from '@/components/ui/button';
import { WorkspaceShell } from '@/components/workspace-shell';
import { pick } from '@/lib/i18n';
import { getRequestLocale } from '@/lib/i18n-server';
import { readInboxSnapshot } from '@/lib/inbox-store';
import { serverActor } from '@/lib/platform/http';
import { service } from '@/lib/platform/service';

export const dynamic = 'force-dynamic';

export async function generateMetadata() {
  const locale = await getRequestLocale();
  return {
    title: pick(locale, '待拍板 · 信号匣', 'Approval Inbox'),
    description: pick(
      locale,
      '集中审批外部信号、Agent 优化提案与内容草稿。',
      'Human-in-the-loop inbox for signals, agent proposals, and drafts.',
    ),
  };
}

export default async function InboxPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const [actor, locale] = await Promise.all([serverActor(), getRequestLocale()]);
  const t = <T,>(zh: T, en: T) => pick(locale, zh, en);
  const [snapshot, home, params] = await Promise.all([
    readInboxSnapshot(),
    service('get_home', {}, actor),
    searchParams,
  ]);

  const recentProjects = (home.projects ?? []) as HomeProject[];
  const initialTab =
    params.tab === 'actions' || params.tab === 'drafts' || params.tab === 'threads'
      ? params.tab
      : 'signals';

  return (
    <WorkspaceShell
      active="inbox"
      title={t('待拍板 · 信号匣', 'Approval Inbox')}
      action={
        <Button render={<Link href="/board" />} size="sm" variant="outline">
          {t('去主线看板', 'Open Board')}
        </Button>
      }
      sidebar={<HomeProjectSidebar projects={recentProjects} />}
    >
      <RuntimeRefresh />
      <InboxWorkspace initialSnapshot={snapshot} initialTab={initialTab} />
    </WorkspaceShell>
  );
}
