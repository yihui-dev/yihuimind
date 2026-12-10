import { withDb } from '@/lib/db';
import { resolveDbConfig } from '@/lib/platform/config';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const db = resolveDbConfig();
    await withDb((query) =>
      query('SELECT version FROM schema_migrations ORDER BY version DESC LIMIT 1'),
    );
    return Response.json(
      {
        status: 'ok',
        dbMode: db.mode,
        ...(db.mode === 'local' && db.dataHash ? { dataHash: db.dataHash } : {}),
        revision: process.env.YIHUIMIND_REVISION ?? 'development',
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    if (process.env.NODE_ENV !== 'test') {
      console.error(
        '[YihuiMind] /api/health failed:',
        error instanceof Error ? error.message : String(error),
      );
    }
    return Response.json({ status: 'unavailable' }, { status: 503 });
  }
}
