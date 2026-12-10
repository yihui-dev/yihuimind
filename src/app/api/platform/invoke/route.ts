import { authenticate } from '@/lib/platform/auth';
import { errorResponse } from '@/lib/platform/http';
import { apiHandler } from '@/lib/platform/http';
const allowed = new Set([
  'list_projects',
  'get_project',
  'update_project',
  'set_project_archived',
  'list_marketing_posts',
  'get_marketing_post',
  'create_marketing_post',
  'update_marketing_post',
  'reschedule_marketing_posts',
  'undo_marketing_reschedule',
  'query_metrics',
  'search_documents',
  'record_published_action',
  'get_sync_status',
  'reconcile_sync',
  'ingest_metrics',
  'import_metric_bundle',
  'get_metric_bundle',
  'sync_pull',
  'sync_claim',
  'sync_ack',
  'sync_heartbeat',
  'list_documents',
  'get_home',
  'query_dashboard',
  'update_delivery',
  'list_mainline_tasks',
  'create_mainline_task',
  'update_mainline_task',
  'delete_mainline_task',
  'index_document',
]);
export async function POST(request: Request) {
  try {
    await authenticate(request, { machineOnly: true });
    const { action, input } = await request.json();
    if (!allowed.has(action)) return Response.json({ error: 'Unknown action' }, { status: 400 });
    return apiHandler(request, action, input ?? {});
  } catch (error) {
    return errorResponse(error);
  }
}
