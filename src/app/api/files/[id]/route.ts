import { authorizeRead, errorResponse } from '@/lib/platform/http';
import path from 'node:path';

import { getFileMimeType, getLibraryDocument, readLibraryDocument } from '@/lib/library';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    await authorizeRead(request);
  } catch (error) {
    return errorResponse(error);
  }
  const { id } = await params;
  const document = getLibraryDocument(id);
  if (!document) return new Response('Not found', { status: 404 });

  if (document.remoteUrl) return Response.redirect(document.remoteUrl, 302);

  try {
    const body = await readLibraryDocument(document);
    const inline = ['pdf', 'html'].includes(
      document.format ?? path.extname(document.sourcePath).slice(1),
    );
    return new Response(body, {
      headers: {
        'Content-Type': getFileMimeType(document),
        'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(path.basename(document.sourcePath))}`,
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch {
    return new Response('Source file unavailable', { status: 404 });
  }
}
