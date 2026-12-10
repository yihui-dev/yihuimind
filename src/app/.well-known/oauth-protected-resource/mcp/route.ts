import { yihuimindConfig } from '@/lib/config';
import { SCOPES } from '@/lib/platform/auth';

export const dynamic = 'force-dynamic';

export async function GET() {
  const origin = process.env.YIHUIMIND_MCP_PUBLIC_URL ?? process.env.YIHUIMIND_PUBLIC_URL;
  if (!origin) {
    return Response.json({ error: 'Public MCP URL is not configured' }, { status: 503 });
  }
  const resource = new URL('/mcp', origin).href;
  // This release implements pre-provisioned service tokens, not an OAuth authorization server.
  return Response.json(
    {
      resource,
      resource_name: `${yihuimindConfig.brand.name} MCP`,
      bearer_methods_supported: ['header'],
      scopes_supported: SCOPES.filter((s) => s !== 'local:adapter'),
    },
    { headers: { 'Cache-Control': 'public, max-age=300' } },
  );
}
