import { z } from 'zod';

import { AuthError, authenticate, checkBrowserOrigin, type Actor } from '@/lib/platform/auth';
import { errorResponse } from '@/lib/platform/http';
import { addTimelineEntry, deleteTimelineEntry, readTimelineStore } from '@/lib/timeline-store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function assertWriteScope(actor: Actor) {
  const canWrite = actor.scopes.some(
    (scope) => scope.endsWith(':write') || scope === 'local:adapter',
  );
  if (!canWrite) {
    throw new AuthError(403, 'FORBIDDEN', '当前会话没有写入时间线的权限');
  }
}

export async function GET(request: Request) {
  try {
    await authenticate(request);
    const store = await readTimelineStore();
    return Response.json(store, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await authenticate(request);
    checkBrowserOrigin(request);
    assertWriteScope(actor);

    const body = await request.json();
    const { entry, store } = await addTimelineEntry(body);
    return Response.json(
      { entry, store },
      { status: 201, headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    if (error instanceof z.ZodError) {
      return Response.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: error.issues[0]?.message ?? '输入格式不正确',
          },
        },
        { status: 400 },
      );
    }
    return errorResponse(error);
  }
}

export async function DELETE(request: Request) {
  try {
    const actor = await authenticate(request);
    checkBrowserOrigin(request);
    assertWriteScope(actor);

    const url = new URL(request.url);
    let id = url.searchParams.get('id')?.trim() ?? '';
    if (!id) {
      try {
        const body = (await request.json()) as { id?: string };
        id = body.id?.trim() ?? '';
      } catch {
        // ignore empty body
      }
    }

    if (!id) {
      return Response.json(
        { error: { code: 'VALIDATION_ERROR', message: '缺少记录 ID' } },
        { status: 400 },
      );
    }

    const { deleted, store } = await deleteTimelineEntry(id);
    if (!deleted) {
      return Response.json(
        { error: { code: 'NOT_FOUND', message: '未找到对应时间线记录' } },
        { status: 404 },
      );
    }

    return Response.json({ deleted: true, store }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return errorResponse(error);
  }
}
