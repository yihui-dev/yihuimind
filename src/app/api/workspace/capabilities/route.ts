import { isLocalRevealEnabled } from '@/lib/local-reveal';
import { authorizeRead, errorResponse } from '@/lib/platform/http';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const actor = await authorizeRead(request);
    const localEnabled = isLocalRevealEnabled(actor);
    return Response.json(
      {
        localApps: localEnabled,
        localMedia: localEnabled,
        markdownSync: localEnabled,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
