import { apiHandler } from '@/lib/platform/http';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  return apiHandler(request, 'list_documents', {
    page: Math.max(1, Number(params.get('page')) || 1),
    pageSize: Math.min(100, Math.max(1, Number(params.get('pageSize')) || 60)),
    project: params.get('project') || undefined,
    projectId: params.get('projectId') || undefined,
    q: params.get('q') || undefined,
    category: params.get('category') || undefined,
    activity: params.get('activity') || undefined,
  });
}
