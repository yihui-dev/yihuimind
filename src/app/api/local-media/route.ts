import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { createReadStream, existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { promisify } from 'node:util';

import { isLocalRevealEnabled, resolveRevealTarget, revealFileInFinder } from '@/lib/local-reveal';
import { authenticate, checkBrowserOrigin } from '@/lib/platform/auth';
import { errorResponse } from '@/lib/platform/http';

const execFileAsync = promisify(execFile);

function getAllowedMediaRoots(): string[] {
  const workspaceRoot = path.resolve(process.cwd());
  const extra = (process.env.YIHUIMIND_LOCAL_EXTRA_ROOTS ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => path.resolve(entry));
  return [workspaceRoot, ...extra].map((root) =>
    root.endsWith(path.sep) ? root : `${root}${path.sep}`,
  );
}

const MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.m4v': 'video/mp4',
  '.webm': 'video/webm',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
};

const VIDEO_EXTS = new Set(['.mp4', '.mov', '.m4v', '.webm']);
const POSTER_CACHE_DIR = '/tmp/ym-local-media-posters';

function sanitizeLocalPath(rawPath: string): string | null {
  const cleaned = rawPath
    .trim()
    .replace(/（[^）]*）\s*$/, '')
    .replace(/\([^)]*\)\s*$/, '')
    .trim();
  if (!cleaned.startsWith('/')) return null;

  const resolved = path.resolve(cleaned);
  if (!getAllowedMediaRoots().some((root) => resolved.startsWith(root))) {
    return null;
  }

  const ext = path.extname(resolved).toLowerCase();
  if (!MIME_BY_EXT[ext]) {
    return null;
  }

  return resolved;
}

function resolveFfmpegBin(): string {
  const candidates = ['/opt/homebrew/bin/ffmpeg', '/usr/local/bin/ffmpeg', '/usr/bin/ffmpeg'];
  for (const bin of candidates) {
    if (existsSync(bin)) return bin;
  }
  return 'ffmpeg';
}

async function getOrCreateVideoPoster(videoPath: string, mtimeMs: number): Promise<Buffer | null> {
  try {
    await fs.mkdir(POSTER_CACHE_DIR, { recursive: true });
    const hash = createHash('sha1')
      .update(`${videoPath}:${Math.floor(mtimeMs)}`)
      .digest('hex');
    const posterPath = path.join(POSTER_CACHE_DIR, `${hash}.jpg`);

    if (existsSync(posterPath)) {
      const stat = await fs.stat(posterPath);
      if (stat.size > 0) {
        return await fs.readFile(posterPath);
      }
    }

    const ffmpeg = resolveFfmpegBin();
    const trySeekTimes = ['00:00:01.200', '00:00:00.100'];
    for (const ss of trySeekTimes) {
      try {
        await execFileAsync(
          ffmpeg,
          [
            '-y',
            '-ss',
            ss,
            '-i',
            videoPath,
            '-frames:v',
            '1',
            '-vf',
            "scale='min(960,iw)':-2",
            '-q:v',
            '3',
            posterPath,
          ],
          { timeout: 12000 },
        );
        if (existsSync(posterPath)) {
          const stat = await fs.stat(posterPath);
          if (stat.size > 0) {
            return await fs.readFile(posterPath);
          }
        }
      } catch {
        // Fallback to next seek timestamp
      }
    }
    return null;
  } catch {
    return null;
  }
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const rawPath = url.searchParams.get('path') ?? '';
  const wantPoster = url.searchParams.get('poster') === '1';

  const resolvedPath = sanitizeLocalPath(rawPath);
  if (!resolvedPath) {
    return new Response('Forbidden or unsupported media path', { status: 403 });
  }

  let stat: Awaited<ReturnType<typeof fs.stat>>;
  try {
    stat = await fs.stat(resolvedPath);
    if (!stat.isFile()) {
      return new Response('Not a file', { status: 404 });
    }
  } catch {
    return new Response('File not found on local disk', { status: 404 });
  }

  const ext = path.extname(resolvedPath).toLowerCase();
  const mimeType = MIME_BY_EXT[ext] ?? 'application/octet-stream';

  if (wantPoster && VIDEO_EXTS.has(ext)) {
    const posterBuf = await getOrCreateVideoPoster(resolvedPath, stat.mtimeMs);
    if (posterBuf) {
      return new Response(new Uint8Array(posterBuf), {
        status: 200,
        headers: {
          'Content-Type': 'image/jpeg',
          'Content-Length': String(posterBuf.byteLength),
          'Cache-Control': 'public, max-age=86400',
        },
      });
    }
    return new Response('Poster unavailable', { status: 404 });
  }

  const fileSize = stat.size;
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
      const suffixLength = Number.parseInt(endStr, 10);
      start = Math.max(0, fileSize - suffixLength);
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
    const nodeStream = createReadStream(resolvedPath, { start, end });
    const webStream = Readable.toWeb(nodeStream) as ReadableStream;

    return new Response(webStream, {
      status: 206,
      headers: {
        'Content-Type': mimeType,
        'Content-Range': `bytes ${start}-${end}/${fileSize}`,
        'Accept-Ranges': 'bytes',
        'Content-Length': String(chunkSize),
        'Cache-Control': 'private, max-age=3600',
      },
    });
  }

  const nodeStream = createReadStream(resolvedPath);
  const webStream = Readable.toWeb(nodeStream) as ReadableStream;

  return new Response(webStream, {
    status: 200,
    headers: {
      'Content-Type': mimeType,
      'Accept-Ranges': 'bytes',
      'Content-Length': String(fileSize),
      'Cache-Control': 'private, max-age=3600',
    },
  });
}

export async function POST(request: Request) {
  try {
    const actor = await authenticate(request);
    checkBrowserOrigin(request);
    if (!isLocalRevealEnabled(actor)) {
      return Response.json(
        { error: '仅支持在本机受保护 macOS 环境中打开 Finder' },
        { status: 403, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    let body: { action?: unknown; path?: unknown };
    try {
      body = (await request.json()) as { action?: unknown; path?: unknown };
    } catch {
      return Response.json(
        { error: '请求体必须是 JSON' },
        { status: 400, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const rawPath = typeof body?.path === 'string' ? body.path : '';
    const resolved = await resolveRevealTarget(rawPath);
    if (!resolved.ok) {
      return Response.json(
        { error: resolved.error },
        { status: resolved.status, headers: { 'Cache-Control': 'no-store' } },
      );
    }

    await revealFileInFinder(resolved.filePath);
    return Response.json(
      {
        ok: true,
        fileName: resolved.fileName,
        kind: resolved.kind,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
