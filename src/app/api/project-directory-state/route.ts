import { authenticate, checkBrowserOrigin } from '@/lib/platform/auth';
import { errorResponse } from '@/lib/platform/http';
import { service } from '@/lib/platform/service';
import { readProjectDirectoryState } from '@/lib/project-directory-state-store';
import { withDb } from '@/lib/db';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  try {
    await authenticate(request);
    return Response.json(
      {
        state: await readProjectDirectoryState(),
        versions: await withDb(async (q) =>
          Object.fromEntries(
            (await q('SELECT id,version FROM projects')).rows.map((r) => [r.id, r.version]),
          ),
        ),
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
export async function POST(request: Request) {
  try {
    const actor = await authenticate(request);
    checkBrowserOrigin(request);
    const input = await request.json();
    await service('project_state', input, actor);
    return GET(request);
  } catch (error) {
    return errorResponse(error);
  }
}
