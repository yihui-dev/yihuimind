import { revalidatePath } from 'next/cache';
import { authenticate, checkBrowserOrigin } from '@/lib/platform/auth';
import { errorResponse } from '@/lib/platform/http';
import { service } from '@/lib/platform/service';
export const dynamic = 'force-dynamic';
export async function GET(request: Request) {
  try {
    const actor = await authenticate(request);
    return Response.json(await service('get_trash', {}, actor), {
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
    const result = await service('trash', await request.json(), actor);
    revalidatePath('/', 'layout');
    return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return errorResponse(error);
  }
}
