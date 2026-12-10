import { headers } from 'next/headers';
import { authenticate, checkBrowserOrigin } from './auth';
import { service, requireScope } from './service';

export async function authorizeRead(request: Request) {
  const actor = await authenticate(request);
  requireScope(actor, 'read');
  return actor;
}

export async function serverActor() {
  return authenticate(
    new Request(process.env.YIHUIMIND_PUBLIC_URL ?? 'http://localhost:4400', {
      headers: await headers(),
    }),
  );
}
export function errorResponse(error: unknown) {
  const e = error as { status?: number; code?: string; message?: string; details?: unknown };
  const status = e.status && e.status >= 400 && e.status < 600 ? e.status : 500;
  if (status === 500)
    console.error('Platform request failed', { code: e.code ?? 'INTERNAL_ERROR' });
  return Response.json(
    {
      error: status === 500 ? '服务暂时不可用，请重试' : e.message,
      code: e.code ?? 'INTERNAL_ERROR',
      details: e.details,
    },
    { status, headers: { 'Cache-Control': 'no-store' } },
  );
}
export async function apiHandler(
  request: Request,
  action: string,
  input?: Record<string, unknown>,
) {
  try {
    const actor = await authenticate(request);
    checkBrowserOrigin(request);
    const body =
      input ??
      (request.method === 'GET'
        ? Object.fromEntries(new URL(request.url).searchParams)
        : await request.json());
    return Response.json(await service(action, body, actor), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
