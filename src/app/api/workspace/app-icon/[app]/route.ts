import { execFile } from 'node:child_process';
import { access, mkdir, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

/**
 * 本机应用图标：从 .app 包里的 .icns 用 sips 转成 64px PNG 返回，
 * 图标不进仓库，显示的永远是本机实际安装的版本；应用没装就 404，前端回退到通用图标。
 */
const iconSources: Record<string, string[]> = {
  finder: ['/System/Library/CoreServices/Finder.app/Contents/Resources/Finder.icns'],
  obsidian: ['/Applications/Obsidian.app/Contents/Resources/icon.icns'],
  cursor: ['/Applications/Cursor.app/Contents/Resources/Cursor.icns'],
  vscode: ['/Applications/Visual Studio Code.app/Contents/Resources/Code.icns'],
};

const ICON_SIZE = 64;
const cacheDir = path.join(os.tmpdir(), 'yihuimind-app-icons');
const inFlight = new Map<string, Promise<Buffer>>();

async function firstExisting(candidates: string[]): Promise<string | undefined> {
  for (const candidate of candidates) {
    try {
      await access(candidate);
      return candidate;
    } catch {
      // 试下一个
    }
  }
  return undefined;
}

async function renderIcon(app: string, source: string): Promise<Buffer> {
  await mkdir(cacheDir, { recursive: true });
  const target = path.join(cacheDir, `${app}-${ICON_SIZE}.png`);
  try {
    return await readFile(target);
  } catch {
    // 还没生成
  }
  await new Promise<void>((resolve, reject) => {
    execFile(
      '/usr/bin/sips',
      ['-s', 'format', 'png', '-z', String(ICON_SIZE), String(ICON_SIZE), source, '--out', target],
      (error) => (error ? reject(error) : resolve()),
    );
  });
  return readFile(target);
}

export async function GET(_request: Request, { params }: { params: Promise<{ app: string }> }) {
  const { app } = await params;
  const candidates = iconSources[app];
  if (!candidates || process.platform !== 'darwin') {
    return new Response('not found', { status: 404 });
  }
  const source = await firstExisting(candidates);
  if (!source) return new Response('app not installed', { status: 404 });

  try {
    let pending = inFlight.get(app);
    if (!pending) {
      pending = renderIcon(app, source).finally(() => inFlight.delete(app));
      inFlight.set(app, pending);
    }
    const png = await pending;
    return new Response(new Uint8Array(png), {
      headers: {
        'Content-Type': 'image/png',
        'Cache-Control': 'private, max-age=86400',
      },
    });
  } catch {
    return new Response('icon unavailable', { status: 500 });
  }
}
