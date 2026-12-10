import Link from 'next/link';

import { SkillDirectory } from '@/components/skill-directory';
import { Button } from '@/components/ui/button';
import { WorkspaceShell } from '@/components/workspace-shell';
import { pick } from '@/lib/i18n';
import { getRequestLocale } from '@/lib/i18n-server';
import { getLiveSkillsBundle } from '@/lib/library';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Agent Skills',
};

export default async function SkillsPage() {
  const locale = await getRequestLocale();
  const t = <T,>(zh: T, en: T) => pick(locale, zh, en);
  const { skills, updatedAt } = getLiveSkillsBundle();
  return (
    <WorkspaceShell
      action={
        <Button render={<Link href="/" />} size="sm" variant="outline">
          {t('返回首页', 'Back to Home')}
        </Button>
      }
      active="skills"
      kicker={t('可复用 Agent 能力', 'Reusable Agent Workflows')}
      title="Agent Skills"
    >
      <SkillDirectory skills={skills} updatedAt={updatedAt} />
    </WorkspaceShell>
  );
}
