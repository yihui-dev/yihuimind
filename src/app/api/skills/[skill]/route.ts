import { getPersonalSkill, personalSkills, readPersonalSkill } from '@/lib/library';
import { prepareSkillDocument } from '@/lib/skill-document';

export const dynamic = 'force-static';

type RouteContext = {
  params: Promise<{ skill: string }>;
};

export async function GET(_request: Request, { params }: RouteContext) {
  const skill = getPersonalSkill((await params).skill);
  if (!skill) return Response.json({ error: 'Skill not found' }, { status: 404 });

  try {
    const source = prepareSkillDocument(await readPersonalSkill(skill));
    return Response.json({ source });
  } catch {
    return Response.json({ error: 'Skill source unavailable' }, { status: 404 });
  }
}

export function generateStaticParams() {
  return personalSkills.map((skill) => ({ skill: skill.id }));
}
