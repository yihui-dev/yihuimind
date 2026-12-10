import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { resolveWorkspaceRoot } from '../platform/config';
import { buildHashedAssetKey, inferAssetMimeType } from './r2';

export const STANDARD_MEDIA_FOLDERS = ['videos', 'screenshots', 'marketing', 'uploads'] as const;
export type StandardMediaFolder = (typeof STANDARD_MEDIA_FOLDERS)[number];

export type LocalAssetSaveResult = {
  storage: 'local';
  key: string;
  relativePath: string;
  absolutePath: string;
  url: string;
  contentType: string;
  size: number;
  sha256: string;
};

/**
 * Resolves the workspace's Git-ignored local media directory (default: `<workspace>/media`).
 * Override with `YIHUIMIND_MEDIA_DIR` if you prefer storing large binaries on an external drive.
 */
export function resolveMediaDir(env: Record<string, string | undefined> = process.env): string {
  const root = resolveWorkspaceRoot();
  const configured = (env.YIHUIMIND_MEDIA_DIR ?? '').trim();
  if (configured) return path.resolve(root, configured);
  return path.resolve(root, 'media');
}

function encodeUrlSegments(relKey: string): string {
  return relKey
    .replace(/^\/+/, '')
    .split('/')
    .filter(Boolean)
    .map((s) => encodeURIComponent(s))
    .join('/');
}

/**
 * Safely resolves a relative key inside the media directory, blocking path traversal
 * and symlinks that escape outside the configured media root.
 */
export async function resolveSafeLocalMediaPath(
  segments: string[],
  mediaRoot = resolveMediaDir(),
): Promise<string | null> {
  if (!segments.length) return null;
  for (const seg of segments) {
    if (
      !seg ||
      seg === '.' ||
      seg === '..' ||
      seg.includes('\0') ||
      seg.includes('/') ||
      seg.includes('\\')
    ) {
      return null;
    }
    if (seg === '.git' || seg === '.env' || seg.startsWith('.env.')) {
      return null;
    }
  }
  const normalizedRoot = path.resolve(mediaRoot);
  const candidate = path.resolve(normalizedRoot, ...segments);
  const rootPrefix = normalizedRoot.endsWith(path.sep)
    ? normalizedRoot
    : `${normalizedRoot}${path.sep}`;
  if (!candidate.startsWith(rootPrefix)) return null;

  try {
    const realRoot = await fs.realpath(normalizedRoot);
    const realCandidate = await fs.realpath(candidate);
    const realPrefix = realRoot.endsWith(path.sep) ? realRoot : `${realRoot}${path.sep}`;
    if (!realCandidate.startsWith(realPrefix)) return null;
    const stat = await fs.stat(realCandidate);
    if (!stat.isFile()) return null;
    return realCandidate;
  } catch {
    return null;
  }
}

/**
 * Saves an uploaded buffer into the Git-ignored local `media/<folder>/` directory
 * and returns a serving URL at `/api/assets/local/<key>`.
 */
export async function saveBufferToLocalMedia(
  fileName: string,
  body: Buffer | Uint8Array,
  options: { folder?: string; contentType?: string; mediaRoot?: string } = {},
): Promise<LocalAssetSaveResult> {
  const mediaRoot = options.mediaRoot ? path.resolve(options.mediaRoot) : resolveMediaDir();
  const sha256 = crypto.createHash('sha256').update(body).digest('hex');
  const folder = options.folder?.trim() || 'uploads';
  const key = buildHashedAssetKey(path.basename(fileName || 'asset.bin'), folder, sha256);
  const absolutePath = path.resolve(mediaRoot, key);
  const rootPrefix = mediaRoot.endsWith(path.sep) ? mediaRoot : `${mediaRoot}${path.sep}`;
  if (!absolutePath.startsWith(rootPrefix)) {
    throw new Error('Resolved local media path escapes media root');
  }

  await fs.mkdir(path.dirname(absolutePath), { recursive: true });
  if (!fsSync.existsSync(absolutePath)) {
    await fs.writeFile(absolutePath, body);
  }

  const workspaceRoot = resolveWorkspaceRoot();
  const relativePath = path.relative(workspaceRoot, absolutePath).split(path.sep).join('/');
  const contentType = options.contentType || inferAssetMimeType(fileName);

  return {
    storage: 'local',
    key,
    relativePath,
    absolutePath,
    url: `/api/assets/local/${encodeUrlSegments(key)}`,
    contentType,
    size: body.byteLength,
    sha256,
  };
}

export async function saveFileToLocalMedia(
  sourceFilePath: string,
  options: { folder?: string; contentType?: string; mediaRoot?: string } = {},
): Promise<LocalAssetSaveResult> {
  const body = await fs.readFile(sourceFilePath);
  return saveBufferToLocalMedia(path.basename(sourceFilePath), body, options);
}
