import { apiHandler, authorizeRead, errorResponse } from '@/lib/platform/http';
import { checkBrowserOrigin } from '@/lib/platform/auth';
import { readMarketingScheduleDataset } from '@/lib/marketing-schedule';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
const actions = new Set([
  'create_marketing_post',
  'update_marketing_post',
  'update_delivery',
  'reschedule_marketing_posts',
  'undo_marketing_reschedule',
]);

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  // The original embedded board refreshes without pagination and expects {records}.
  if (!params.has('page') && !params.has('pageSize')) {
    try {
      const actor = await authorizeRead(request);
      checkBrowserOrigin(request);
      return Response.json(await readMarketingScheduleDataset(actor), {
        headers: { 'Cache-Control': 'no-store, max-age=0' },
      });
    } catch (error) {
      return errorResponse(error);
    }
  }
  return apiHandler(request, 'list_marketing_posts', {
    page: Math.max(1, Number(params.get('page')) || 1),
    pageSize: Math.min(Number(params.get('pageSize')) || 200, 200),
    projectId: params.get('project') || undefined,
    status: params.get('status') || undefined,
    q: params.get('q') || undefined,
  });
}
export async function POST(request: Request) {
  let body: { action?: string; input?: Record<string, unknown> };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: '请求体必须是 JSON' }, { status: 400 });
  }
  if (!body.action || !actions.has(body.action))
    return Response.json({ error: '不支持的营销操作' }, { status: 400 });
  return apiHandler(request, body.action, body.input ?? {});
}
