import { getShanghaiTodayStr, getWeekMondayStr } from '@/lib/mainline-board';
import { resolveWeeklyPlanHref } from '@/lib/mainline-board-server';
import { checkBrowserOrigin } from '@/lib/platform/auth';
import { apiHandler, authorizeRead, errorResponse } from '@/lib/platform/http';
import { service } from '@/lib/platform/service';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const allowedWriteActions = new Set([
  'create_mainline_task',
  'update_mainline_task',
  'delete_mainline_task',
  'reorder_mainline_tasks',
  'rollover_overdue_tasks',
]);

export async function GET(request: Request) {
  try {
    const actor = await authorizeRead(request);
    checkBrowserOrigin(request);
    const params = new URL(request.url).searchParams;
    const input = {
      week: params.get('week') || undefined,
      from: params.get('from') || undefined,
      to: params.get('to') || undefined,
      date: params.get('date') || undefined,
      status: params.get('status') || undefined,
      projectTag: params.get('projectTag') || undefined,
      scope: params.get('scope') || undefined,
    };
    const result = await service('list_mainline_tasks', input, actor);
    const anchorDate = result.from ?? getShanghaiTodayStr();
    const weeklyPlanHref = await resolveWeeklyPlanHref(getWeekMondayStr(anchorDate));
    return Response.json(
      { ...result, weeklyPlanHref },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  let body: { action?: string; input?: Record<string, unknown> };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: '请求体必须是 JSON' }, { status: 400 });
  }
  if (!body.action || !allowedWriteActions.has(body.action)) {
    return Response.json({ error: '不支持的主线看板操作' }, { status: 400 });
  }
  return apiHandler(request, body.action, body.input ?? {});
}
