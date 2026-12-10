import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const VOLUMES_ROOT = `${path.sep}Volumes`;

function configuredExtraRoots(): string[] {
  return (process.env.YIHUIMIND_LOCAL_EXTRA_ROOTS ?? '')
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean)
    .map((entry) => path.resolve(entry));
}

const MEDIA_EXTENSIONS = new Set([
  '.mp4',
  '.mov',
  '.m4v',
  '.webm',
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.svg',
  '.avif',
]);

const MARKDOWN_EXTENSIONS = new Set(['.md', '.mdx']);
const SAFE_BASENAME_RE = /^[a-zA-Z0-9._\-\u4e00-\u9fff ]+$/;

export type RevealResolution =
  | {
      ok: true;
      filePath: string;
      fileName: string;
      kind: 'media' | 'markdown' | 'file';
    }
  | {
      ok: false;
      status: 400 | 403 | 404;
      error: string;
    };

export type ResolveLocalFileOptions = {
  workspaceRoot?: string;
  extraRoots?: string[];
  allowVolumes?: boolean;
};

/**
 * Only enable macOS Finder reveal when running on local macOS with an explicit
 * loopback / local:adapter identity and local capabilities enabled.
 */
export function isLocalRevealEnabled(
  actor?: { scopes?: readonly string[] } | null,
  env: Record<string, string | undefined> = process.env,
  platform: NodeJS.Platform = process.platform,
): boolean {
  if (platform !== 'darwin') return false;
  if (env.YIHUIMIND_LOCAL_CAPABILITIES === 'false') return false;
  if (env.YIHUIMIND_LOCAL_ADAPTER === 'disabled') return false;
  if (!actor || !Array.isArray(actor.scopes)) return false;
  return actor.scopes.includes('local:adapter');
}

function isWithinRoot(candidate: string, root: string): boolean {
  const normalizedRoot = path.resolve(root);
  const prefix = normalizedRoot.endsWith(path.sep)
    ? normalizedRoot
    : `${normalizedRoot}${path.sep}`;
  return candidate.startsWith(prefix);
}

function isAllowedVolumePath(candidate: string): boolean {
  if (!isWithinRoot(candidate, VOLUMES_ROOT)) return false;
  const rel = candidate.slice(VOLUMES_ROOT.length + 1);
  const segments = rel.split(path.sep).filter(Boolean);
  // Require at least /Volumes/<volumeName>/<file> and reject macOS root symlink.
  if (segments.length < 2) return false;
  if (segments[0] === 'Macintosh HD') return false;
  return true;
}

function hasForbiddenSegment(targetPath: string): boolean {
  const segments = targetPath.split(path.sep).filter(Boolean);
  return segments.some(
    (seg) => seg === '.git' || seg === '.ssh' || seg === '.env' || seg.startsWith('.env.'),
  );
}

function stripTrailingNote(raw: string): string {
  const trimmed = raw.trim();
  const noteMatch = trimmed.match(/(\.[a-zA-Z0-9]{1,8})(?:（[^）]*）|\([^)]*\))\s*$/);
  if (noteMatch) {
    return trimmed.replace(/(?:（[^）]*）|\([^)]*\))\s*$/, '').trim();
  }
  return trimmed;
}

function detectFileKind(filePath: string): 'media' | 'markdown' | 'file' {
  const ext = path.extname(filePath).toLowerCase();
  if (MEDIA_EXTENSIONS.has(ext)) return 'media';
  if (MARKDOWN_EXTENSIONS.has(ext)) return 'markdown';
  return 'file';
}

function isSyntacticallyAllowed(
  candidate: string,
  exactRoots: string[],
  allowVolumes: boolean,
): boolean {
  if (exactRoots.some((root) => isWithinRoot(candidate, root))) return true;
  if (allowVolumes && isAllowedVolumePath(candidate)) return true;
  return false;
}

async function resolveRealRoots(roots: string[]): Promise<string[]> {
  const out: string[] = [];
  for (const root of roots) {
    const resolved = path.resolve(root);
    try {
      const real = await fs.realpath(resolved);
      if (!out.includes(real)) out.push(real);
    } catch {
      if (!out.includes(resolved)) out.push(resolved);
    }
  }
  return out;
}

/**
 * Validates that a relative (workspace) or absolute local path is strictly
 * within allowed local roots (pre-check + post-realpath check) and points to a
 * real regular file.
 */
export async function resolveAllowedLocalFile(
  rawPath: string,
  options: ResolveLocalFileOptions = {},
): Promise<RevealResolution> {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    return { ok: false, status: 400, error: '缺少文件路径参数' };
  }
  if (/[\0\r\n]/.test(rawPath)) {
    return { ok: false, status: 400, error: '非法文件路径参数' };
  }

  const cleaned = stripTrailingNote(rawPath);
  if (!cleaned || /^https?:\/\//i.test(cleaned)) {
    return { ok: false, status: 400, error: '无效的本地文件路径' };
  }

  const workspaceRoot = path.resolve(
    options.workspaceRoot ?? /* turbopackIgnore: true */ process.cwd(),
  );
  const allowVolumes =
    options.allowVolumes !== undefined
      ? options.allowVolumes
      : process.env.YIHUIMIND_LOCAL_ALLOW_VOLUMES === 'true';
  const exactRoots = [workspaceRoot, ...configuredExtraRoots(), ...(options.extraRoots ?? [])].map(
    (r) => path.resolve(r),
  );

  let candidate: string;
  if (cleaned.startsWith('/')) {
    candidate = path.resolve(cleaned);
    if (!isSyntacticallyAllowed(candidate, exactRoots, allowVolumes)) {
      return {
        ok: false,
        status: 403,
        error: '文件路径不在允许的本机白名单范围内',
      };
    }
  } else {
    candidate = path.resolve(workspaceRoot, cleaned);
    if (!isWithinRoot(candidate, workspaceRoot)) {
      return {
        ok: false,
        status: 403,
        error: '相对路径不允许越出工作区目录',
      };
    }
  }

  if (hasForbiddenSegment(candidate)) {
    return {
      ok: false,
      status: 403,
      error: '不允许访问受保护的系统或敏感文件',
    };
  }

  let realCandidate: string;
  try {
    realCandidate = await fs.realpath(candidate);
  } catch {
    return {
      ok: false,
      status: 404,
      error: '本机未找到该原文件（可能已移动或外置硬盘未挂载）',
    };
  }

  const realExactRoots = await resolveRealRoots(exactRoots);
  if (
    !isSyntacticallyAllowed(realCandidate, realExactRoots, allowVolumes) ||
    hasForbiddenSegment(realCandidate)
  ) {
    return {
      ok: false,
      status: 403,
      error: '文件实际路径超出允许范围',
    };
  }

  try {
    const stat = await fs.stat(realCandidate);
    if (!stat.isFile()) {
      return { ok: false, status: 404, error: '目标路径不是有效文件' };
    }
  } catch {
    return {
      ok: false,
      status: 404,
      error: '本机未找到该原文件（可能已移动或外置硬盘未挂载）',
    };
  }

  return {
    ok: true,
    filePath: realCandidate,
    fileName: path.basename(realCandidate),
    kind: detectFileKind(realCandidate),
  };
}

export function extractSafeRemoteMediaFileName(rawUrl: string): string | null {
  if (typeof rawUrl !== 'string' || !rawUrl.trim() || /[\0\r\n]/.test(rawUrl)) {
    return null;
  }
  const cleaned = stripTrailingNote(rawUrl);
  let parsed: URL;
  try {
    parsed = new URL(cleaned);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return null;
  }

  let decodedBasename: string;
  try {
    decodedBasename = decodeURIComponent(path.posix.basename(parsed.pathname));
  } catch {
    return null;
  }

  if (
    !decodedBasename ||
    decodedBasename.length < 3 ||
    decodedBasename.length > 240 ||
    decodedBasename.includes('..') ||
    decodedBasename.includes('/') ||
    decodedBasename.includes('\\') ||
    !SAFE_BASENAME_RE.test(decodedBasename)
  ) {
    return null;
  }

  const ext = path.extname(decodedBasename).toLowerCase();
  if (!MEDIA_EXTENSIONS.has(ext)) {
    return null;
  }

  return decodedBasename;
}

/**
 * Given a Cloudflare R2 media URL (whose basename matches the original local
 * file or `<timestamp>_<basename>`), safely search whitelisted local roots via
 * scoped macOS Spotlight (`mdfind -onlyin`) and validate the match.
 */
export async function findLocalMediaForRemoteUrl(
  remoteUrl: string,
  options: ResolveLocalFileOptions & { searchRoots?: string[] } = {},
): Promise<RevealResolution> {
  const safeName = extractSafeRemoteMediaFileName(remoteUrl);
  if (!safeName) {
    return { ok: false, status: 400, error: '无法从链接解析有效的素材文件名' };
  }

  const workspaceRoot = path.resolve(
    options.workspaceRoot ?? /* turbopackIgnore: true */ process.cwd(),
  );
  const configuredRoots = options.searchRoots ?? [...configuredExtraRoots(), workspaceRoot];
  const existingRoots = [...new Set(configuredRoots.map((r) => path.resolve(r)))].filter((r) =>
    existsSync(r),
  );

  if (existingRoots.length === 0) {
    return {
      ok: false,
      status: 404,
      error: '本机未找到该素材原文件（外置硬盘可能未挂载）',
    };
  }

  let rawMatches: string[] = [];
  try {
    const args = [
      ...existingRoots.flatMap((root) => ['-onlyin', root]),
      `kMDItemFSName == '*${safeName}'`,
    ];
    const { stdout } = await execFileAsync('/usr/bin/mdfind', args, {
      timeout: 2500,
      maxBuffer: 512 * 1024,
    });
    rawMatches = stdout
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
  } catch {
    return {
      ok: false,
      status: 404,
      error: '本机未找到该素材原文件（可能仅存 R2 或外置硬盘未挂载）',
    };
  }

  const lowerTarget = safeName.toLowerCase();
  const scored: Array<{
    filePath: string;
    fileName: string;
    score: number;
    mtimeMs: number;
  }> = [];

  for (const matchPath of rawMatches.slice(0, 30)) {
    const baseLower = path.basename(matchPath).toLowerCase();
    const isExact = baseLower === lowerTarget;
    const isPrefixed = baseLower.endsWith(`_${lowerTarget}`);
    if (!isExact && !isPrefixed) continue;

    const checked = await resolveAllowedLocalFile(matchPath, options);
    if (!checked.ok) continue;

    let mtimeMs = 0;
    try {
      mtimeMs = (await fs.stat(checked.filePath)).mtimeMs;
    } catch {
      continue;
    }

    let score = 0;
    if (checked.filePath.startsWith(`${workspaceRoot}${path.sep}`)) {
      score += 20;
    }
    if (isExact) score += 5;

    scored.push({
      filePath: checked.filePath,
      fileName: checked.fileName,
      score,
      mtimeMs,
    });
  }

  if (scored.length === 0) {
    return {
      ok: false,
      status: 404,
      error: '本机未找到该素材原文件（可能仅存 R2 或外置硬盘未挂载）',
    };
  }

  scored.sort((a, b) => b.score - a.score || b.mtimeMs - a.mtimeMs);
  const best = scored[0];
  return {
    ok: true,
    filePath: best.filePath,
    fileName: best.fileName,
    kind: 'media',
  };
}

export async function resolveRevealTarget(
  rawPath: string,
  options: ResolveLocalFileOptions = {},
): Promise<RevealResolution> {
  if (typeof rawPath !== 'string' || !rawPath.trim()) {
    return { ok: false, status: 400, error: '缺少文件路径参数' };
  }
  const trimmed = rawPath.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return findLocalMediaForRemoteUrl(trimmed, options);
  }
  return resolveAllowedLocalFile(trimmed, options);
}

export async function revealFileInFinder(filePath: string): Promise<void> {
  await execFileAsync('/usr/bin/open', ['-R', filePath], { timeout: 5000 });
}
