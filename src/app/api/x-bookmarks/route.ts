import { getEnabledModules } from '@/lib/config';
import { AuthError, authenticate, type Actor } from '@/lib/platform/auth';
import { authorizeRead, errorResponse } from '@/lib/platform/http';
import {
  bookmarkCallerAllowed,
  bookmarkCheckpoint,
  bookmarkOriginAllowed,
  isLocalBookmarkRequest,
} from '@/lib/x-bookmarks';
import {
  configuredBookmarkAccounts,
  readBookmarkStore,
  saveBookmarkBatch,
} from '@/lib/x-bookmarks-store';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const MAX_BATCH_BYTES = 2_000_000;

function corsHeaders(request: Request) {
  const result: Record<string, string> = { 'Cache-Control': 'no-store', Vary: 'Origin' };
  if (isLocalBookmarkRequest(request) && bookmarkOriginAllowed(request)) {
    result['Access-Control-Allow-Origin'] = request.headers.get('origin')!;
  }
  return result;
}

function reply(request: Request, body: unknown, status = 200) {
  return Response.json(body, { status, headers: corsHeaders(request) });
}

function assertWriteScope(actor: Actor) {
  if (!actor.scopes.some((scope) => scope.endsWith(':write') || scope === 'local:adapter')) {
    throw new AuthError(403, 'FORBIDDEN', '当前会话没有写入 X 收藏的权限');
  }
}

async function authError(request: Request, check: () => Promise<unknown>) {
  try {
    await check();
    return null;
  } catch (error) {
    const response = errorResponse(error);
    for (const [key, value] of Object.entries(corsHeaders(request))) {
      response.headers.set(key, value);
    }
    return response;
  }
}

async function readLimitedJson(request: Request) {
  // Stream with a byte limit instead of trusting Content-Length.
  const reader = request.body?.getReader();
  if (!reader) throw new Error('缺少同步内容');
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BATCH_BYTES) {
      await reader.cancel();
      return { tooLarge: true as const };
    }
    chunks.push(value);
  }
  return { tooLarge: false as const, input: JSON.parse(Buffer.concat(chunks).toString('utf8')) };
}

export function OPTIONS(request: Request) {
  if (!isLocalBookmarkRequest(request) || !bookmarkOriginAllowed(request)) {
    return new Response(null, { status: 403 });
  }
  return new Response(null, {
    status: 204,
    headers: {
      ...corsHeaders(request),
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-YM-Bookmarks',
    },
  });
}

export async function GET(request: Request) {
  if (!getEnabledModules().xBookmarks) return reply(request, { error: 'X 收藏模块未启用' }, 404);
  const denied = await authError(request, () => authorizeRead(request));
  if (denied) return denied;

  const params = new URL(request.url).searchParams;
  const wantsCheckpoint = params.has('checkpoint');
  if (wantsCheckpoint && (!isLocalBookmarkRequest(request) || !bookmarkCallerAllowed(request))) {
    return reply(request, { error: '请通过本机插件读取同步记录' }, 403);
  }

  let store: Awaited<ReturnType<typeof readBookmarkStore>>;
  try {
    store = await readBookmarkStore();
  } catch {
    return reply(request, { error: '无法读取本地收藏文件，请检查文件完整性' }, 500);
  }
  if (!wantsCheckpoint) return reply(request, store);
  try {
    return reply(
      request,
      bookmarkCheckpoint(store, params.get('account'), configuredBookmarkAccounts()),
    );
  } catch (error) {
    return reply(request, { error: (error as Error).message }, 403);
  }
}

export async function POST(request: Request) {
  if (!getEnabledModules().xBookmarks) return reply(request, { error: 'X 收藏模块未启用' }, 404);
  if (
    !isLocalBookmarkRequest(request) ||
    !bookmarkCallerAllowed(request) ||
    request.headers.get('x-ym-bookmarks') !== '1'
  ) {
    return reply(request, { error: '收藏只能由本机插件写入' }, 403);
  }
  const denied = await authError(request, async () =>
    assertWriteScope(await authenticate(request)),
  );
  if (denied) return denied;
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return reply(request, { error: '请求体必须是 JSON' }, 415);
  }
  try {
    const body = await readLimitedJson(request);
    if (body.tooLarge) return reply(request, { error: '单批内容过大' }, 413);
    const result = await saveBookmarkBatch(body.input);
    return reply(request, {
      added: result.added,
      total: result.store.items.length,
      run: result.run,
    });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      return reply(request, { error: '收藏正在写入，请稍后重试' }, 409);
    }
    return reply(request, { error: error instanceof Error ? error.message : '保存失败' }, 400);
  }
}
