import { authorizeRead, errorResponse } from '@/lib/platform/http';
import { updateMarkdown } from '@/lib/platform/markdown';
import { service } from '@/lib/platform/service';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const actor = await authorizeRead(request),
      { id } = await params;
    const post = await service('get_marketing_post', { id }, actor);
    const text =
      updateMarkdown('', post) +
      '\n<!-- 数据库导出：不包含仅保存在本机 Markdown 文件中的手写备注。 -->\n';
    return new Response(text, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Content-Disposition': 'inline; filename="marketing.md"',
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
