import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';

import { resolveWorkspacePath } from '@/lib/library';
import { isLocalRevealEnabled } from '@/lib/local-reveal';
import { authenticate, checkBrowserOrigin } from '@/lib/platform/auth';
import { errorResponse } from '@/lib/platform/http';
import { isSameRequestOrigin } from '@/lib/request-origin';

const appCommands: Record<string, (absolutePath: string) => string[]> = {
  finder: (absolutePath) => ['-R', absolutePath],
  cursor: (absolutePath) => ['-a', 'Cursor', absolutePath],
  vscode: (absolutePath) => ['-a', 'Visual Studio Code', absolutePath],
  // 仓库本身是一个 Obsidian vault（根目录有 .obsidian），按绝对路径打开会命中该 vault。
  obsidian: (absolutePath) => [`obsidian://open?path=${encodeURIComponent(absolutePath)}`],
};

/** 用本机应用打开工作区里的文件：POST { path: 相对仓库根目录的路径, app: finder | obsidian | cursor | vscode }。 */
export async function POST(request: Request) {
  try {
    const actor = await authenticate(request);
    checkBrowserOrigin(request);
    if (!isSameRequestOrigin(request)) {
      return Response.json({ error: '不允许从外部页面打开本机应用' }, { status: 403 });
    }
    if (!isLocalRevealEnabled(actor)) {
      return Response.json({ error: '仅支持在本机受保护 macOS 环境中打开' }, { status: 403 });
    }
  } catch (error) {
    return errorResponse(error);
  }

  let body: { path?: unknown; app?: unknown };
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: '请求体必须是 JSON' }, { status: 400 });
  }

  const relativePath = typeof body.path === 'string' ? body.path : '';
  const app = typeof body.app === 'string' ? body.app : '';
  const buildArgs = appCommands[app];
  if (!relativePath || !buildArgs) {
    return Response.json({ error: '缺少 path 或不支持的 app' }, { status: 400 });
  }

  let absolutePath: string;
  try {
    absolutePath = resolveWorkspacePath(relativePath);
    await fs.access(absolutePath);
  } catch {
    return Response.json({ error: '文件不在工作区内或不存在' }, { status: 404 });
  }

  try {
    await new Promise<void>((resolve, reject) => {
      execFile('/usr/bin/open', buildArgs(absolutePath), (error) =>
        error ? reject(error) : resolve(),
      );
    });
    return Response.json({ ok: true });
  } catch (error) {
    return Response.json({ error: `打开失败：${(error as Error).message}` }, { status: 500 });
  }
}
