import { ArrowLeftIcon } from '@phosphor-icons/react/dist/ssr';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';

import { MarkdownDocument } from '@/components/markdown-document';
import { WorkspaceShell } from '@/components/workspace-shell';
import { getPersonalSkill, personalSkills, readPersonalSkill } from '@/lib/library';
import { prepareSkillDocument } from '@/lib/skill-document';

type PageProps = { params: Promise<{ skill: string }> };

export default async function SkillPage({ params }: PageProps) {
  const skill = getPersonalSkill((await params).skill);
  if (!skill) notFound();

  let source: string;
  try {
    source = await readPersonalSkill(skill);
  } catch {
    notFound();
  }

  return (
    <WorkspaceShell
      active="skills"
      kicker={`Agent Skill / ${skill.category}`}
      title={skill.name}
      action={
        <Link className="hub-primary-action" href="/skills">
          <ArrowLeftIcon size={16} weight="bold" />
          返回 Skills
        </Link>
      }
    >
      <section className="hub-section skill-detail-section">
        <header className="skill-detail-intro">
          <p>{skill.summary}</p>
          <code>${skill.name}</code>
        </header>
        <MarkdownDocument source={prepareSkillDocument(source)} className="skill-document" />
      </section>
    </WorkspaceShell>
  );
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const skill = getPersonalSkill((await params).skill);
  return skill ? { title: skill.name, description: skill.summary } : {};
}

export function generateStaticParams() {
  return personalSkills.map((skill) => ({ skill: skill.id }));
}
