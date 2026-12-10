import fs from 'node:fs/promises';

import { getLibraryDocument, resolveWorkspacePath } from '@/lib/library';

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const origin = request.headers.get('origin');
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  const protocol =
    request.headers.get('x-forwarded-proto') ?? new URL(request.url).protocol.replace(':', '');
  const expectedOrigin = host ? `${protocol}://${host}` : new URL(request.url).origin;
  if (!sameRequestOrigin(origin, expectedOrigin)) {
    return Response.json({ error: '不允许从外部页面调用 Finder' }, { status: 403 });
  }

  if (process.platform !== 'darwin') {
    return Response.json({ error: '仅支持在本机 macOS 中打开 Finder' }, { status: 501 });
  }

  const document = getLibraryDocument((await params).id);
  if (!document) return Response.json({ error: '文件不存在' }, { status: 404 });

  const absolutePath = resolveWorkspacePath(document.sourcePath);
  try {
    await fs.access(absolutePath);
    const { execFile } = await import('node:child_process');
    await new Promise<void>((resolve, reject) => {
      execFile('/usr/bin/open', ['-R', absolutePath], (error) =>
        error ? reject(error) : resolve(),
      );
    });
    return Response.json({ ok: true });
  } catch {
    return Response.json({ error: '无法在 Finder 中定位该文件' }, { status: 404 });
  }
}

function sameRequestOrigin(origin: string | null, expectedOrigin: string) {
  if (!origin) return false;
  if (origin === expectedOrigin) return true;

  try {
    const actual = new URL(origin);
    const expected = new URL(expectedOrigin);
    const loopbackHosts = new Set(['127.0.0.1', 'localhost', '[::1]']);
    return (
      actual.protocol === expected.protocol &&
      actual.port === expected.port &&
      loopbackHosts.has(actual.hostname) &&
      loopbackHosts.has(expected.hostname)
    );
  } catch {
    return false;
  }
}
