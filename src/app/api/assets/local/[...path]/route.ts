import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { authenticate } from '@/lib/platform/auth';
import { errorResponse } from '@/lib/platform/http';
import { requireScope } from '@/lib/platform/service';
import { resolveSafeLocalMediaPath } from '@/lib/storage/local-media';
import { inferAssetMimeType } from '@/lib/storage/r2';

export const dynamic = 'force-dynamic';

export async function GET(request: Request, context: { params: Promise<{ path: string[] }> }) {
  try {
    const actor = await authenticate(request);
    requireScope(actor, 'read');

    const { path: rawSegments } = await context.params;
    const segments = (rawSegments ?? []).map((s) => decodeURIComponent(s));
    const resolved = await resolveSafeLocalMediaPath(segments);
    if (!resolved) {
      return new Response('Media asset not found', { status: 404 });
    }

    const stat = await fs.stat(resolved);
    const fileSize = stat.size;
    const mimeType = inferAssetMimeType(resolved);
    const ext = path.extname(resolved).toLowerCase();
    const isActiveMarkup = ext === '.svg' || ext === '.html' || ext === '.htm';
    const securityHeaders: Record<string, string> = {
      'X-Content-Type-Options': 'nosniff',
      ...(isActiveMarkup ? { 'Content-Security-Policy': "default-src 'none'; sandbox" } : {}),
    };

    const rangeHeader = request.headers.get('range');
    if (rangeHeader) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (!match) {
        return new Response('Invalid Range', {
          status: 416,
          headers: { 'Content-Range': `bytes */${fileSize}` },
        });
      }
      const startStr = match[1];
      const endStr = match[2];
      let start = startStr ? Number.parseInt(startStr, 10) : 0;
      let end = endStr ? Number.parseInt(endStr, 10) : fileSize - 1;
      if (!startStr && endStr) {
        start = Math.max(0, fileSize - Number.parseInt(endStr, 10));
        end = fileSize - 1;
      }
      if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start >= fileSize) {
        return new Response('Range Not Satisfiable', {
          status: 416,
          headers: { 'Content-Range': `bytes */${fileSize}` },
        });
      }
      end = Math.min(end, fileSize - 1);
      const chunkSize = end - start + 1;
      const webStream = Readable.toWeb(
        createReadStream(resolved, { start, end }),
      ) as ReadableStream;
      return new Response(webStream, {
        status: 206,
        headers: {
          ...securityHeaders,
          'Content-Type': mimeType,
          'Content-Range': `bytes ${start}-${end}/${fileSize}`,
          'Accept-Ranges': 'bytes',
          'Content-Length': String(chunkSize),
          'Cache-Control': 'private, max-age=3600',
        },
      });
    }

    const webStream = Readable.toWeb(createReadStream(resolved)) as ReadableStream;
    return new Response(webStream, {
      status: 200,
      headers: {
        ...securityHeaders,
        'Content-Type': mimeType,
        'Accept-Ranges': 'bytes',
        'Content-Length': String(fileSize),
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch (error) {
    return errorResponse(error);
  }
}
