import { getLiveSkillsBundle } from '@/lib/library';
import { serverActor } from '@/lib/platform/http';
import { service } from '@/lib/platform/service';
import { readTimelineStore } from '@/lib/timeline-store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get('query')?.trim();
  if (!query) return Response.json([]);
  const needle = query.toLocaleLowerCase();

  try {
    const [docData, timelineStore] = await Promise.all([
      service('search_documents', { q: query, pageSize: 20 }, await serverActor()),
      readTimelineStore().catch(() => ({ entries: [] })),
    ]);

    const skillMatches = getLiveSkillsBundle()
      .skills.filter((s) =>
        `${s.name} ${s.id} ${s.category} ${s.summary}`.toLocaleLowerCase().includes(needle),
      )
      .slice(0, 8)
      .map((s) => ({
        id: `skill:${s.id}`,
        url: `/skills/${s.id}`,
        type: 'page' as const,
        content: s.name,
        breadcrumbs: [`个人 Skill · ${s.category}`, ...(s.summary ? [s.summary] : [])],
      }));

    const timelineMatches = [...timelineStore.entries]
      .reverse()
      .filter((e) =>
        `${e.title} ${e.summary ?? ''} ${e.project} ${(e.tags ?? []).join(' ')}`
          .toLocaleLowerCase()
          .includes(needle),
      )
      .slice(0, 6)
      .map((e) => ({
        id: `timeline:${e.id}`,
        url: `/timeline?date=${e.date}`,
        type: 'page' as const,
        content: e.title,
        breadcrumbs: [`时间线 · ${e.date} · ${e.project}`, ...(e.summary ? [e.summary] : [])],
      }));

    const docMatches = (docData.items ?? []).map(
      (item: { id: string; href: string; title: string; project?: string; summary?: string }) => ({
        id: item.id,
        url: item.href,
        type: 'page' as const,
        content: item.title,
        breadcrumbs: [item.project ?? '文档库', ...(item.summary ? [item.summary] : [])],
      }),
    );

    return Response.json([...skillMatches, ...docMatches, ...timelineMatches], {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch {
    return Response.json({ error: '搜索索引暂时不可用，请重试' }, { status: 503 });
  }
}
