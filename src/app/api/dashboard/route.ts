import { getDashboardData } from '@/lib/metrics';
import { serverActor } from '@/lib/platform/http';
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export async function GET() {
  try {
    return Response.json(await getDashboardData(await serverActor()), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch {
    return Response.json({ error: '指标读取失败，请重试' }, { status: 503 });
  }
}
