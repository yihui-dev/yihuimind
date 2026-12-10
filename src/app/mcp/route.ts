import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { authenticate } from '@/lib/platform/auth';
import { createMcpServer } from '@/lib/platform/mcp';
import { errorResponse } from '@/lib/platform/http';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export async function POST(request: Request) {
  try {
    const actor = await authenticate(request, { machineOnly: true });
    const origin = request.headers.get('origin');
    const allowed = (
      process.env.YIHUIMIND_ALLOWED_ORIGINS ??
      process.env.YIHUIMIND_PUBLIC_URL ??
      ''
    ).split(',');
    if (origin && !allowed.includes(origin))
      return Response.json({ error: 'Origin rejected' }, { status: 403 });
    const server = createMcpServer(actor);
    const transport = new WebStandardStreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    await server.connect(transport);
    try {
      const response = await transport.handleRequest(request);
      const body = await response.text();
      return new Response(body, { status: response.status, headers: response.headers });
    } finally {
      await server.close();
    }
  } catch (error) {
    const response = errorResponse(error);
    if (response.status === 401)
      response.headers.set('WWW-Authenticate', 'Bearer realm="yihuimind"');
    return response;
  }
}
export async function GET(request: Request) {
  try {
    await authenticate(request, { machineOnly: true });
    return Response.json(
      { error: 'Stateless MCP supports POST only' },
      { status: 405, headers: { Allow: 'POST' } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
export const DELETE = GET;
