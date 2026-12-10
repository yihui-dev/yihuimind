import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Zero-dependency Cloudflare R2 / S3-compatible object storage client (AWS SigV4).
 * When R2 environment variables are not configured, getR2Config() returns null and
 * YihuiMind runs 100% locally without any cloud storage requirement.
 */

export type R2Config = {
  /** Base S3 endpoint URL, e.g. https://<accountId>.r2.cloudflarestorage.com or custom MinIO/S3 endpoint */
  endpoint: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  bucket: string;
  prefix: string;
  publicBaseUrl?: string;
};

export type R2UploadResult = {
  key: string;
  url: string | null;
  contentType: string;
  size: number;
  sha256: string;
  skipped?: boolean;
};

const MIME_BY_EXT: Record<string, string> = {
  '.mp4': 'video/mp4',
  '.mov': 'video/quicktime',
  '.webm': 'video/webm',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.svg': 'image/svg+xml',
  '.avif': 'image/avif',
  '.pdf': 'application/pdf',
  '.zip': 'application/zip',
  '.tar': 'application/x-tar',
  '.gz': 'application/gzip',
  '.json': 'application/json',
  '.csv': 'text/csv; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
};

export function inferAssetMimeType(filePath: string): string {
  const ext = path.extname(filePath).toLowerCase();
  return MIME_BY_EXT[ext] ?? 'application/octet-stream';
}

function normalizePrefix(raw?: string): string {
  const trimmed = (raw ?? 'yihuimind/').trim().replace(/^\/+/, '');
  if (!trimmed) return '';
  return trimmed.endsWith('/') ? trimmed : `${trimmed}/`;
}

export function getR2Config(
  env: Record<string, string | undefined> = process.env,
): R2Config | null {
  const accountId = (env.R2_ACCOUNT_ID ?? '').trim();
  const customEndpoint = (env.R2_ENDPOINT ?? '').trim().replace(/\/+$/, '');
  const accessKeyId = (env.R2_ACCESS_KEY_ID ?? '').trim();
  const secretAccessKey = (env.R2_SECRET_ACCESS_KEY ?? '').trim();
  const bucket = (env.R2_BUCKET ?? '').trim();

  const endpoint =
    customEndpoint || (accountId ? `https://${accountId}.r2.cloudflarestorage.com` : '');
  if (!endpoint || !accessKeyId || !secretAccessKey || !bucket) {
    return null;
  }

  const parsed = new URL(endpoint);
  if (
    parsed.protocol !== 'https:' &&
    !['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname)
  ) {
    throw new Error('R2_ENDPOINT must use HTTPS (except for localhost/127.0.0.1 testing)');
  }

  return {
    endpoint,
    region: (env.R2_REGION ?? 'auto').trim() || 'auto',
    accessKeyId,
    secretAccessKey,
    bucket,
    prefix: normalizePrefix(env.R2_PREFIX),
    publicBaseUrl: (env.R2_PUBLIC_BASE_URL ?? '').trim().replace(/\/+$/, '') || undefined,
  };
}

export function isR2Configured(env: Record<string, string | undefined> = process.env): boolean {
  return getR2Config(env) !== null;
}

function sha256Hex(data: string | Buffer | Uint8Array): string {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmac(key: string | Buffer, data: string): Buffer {
  return crypto.createHmac('sha256', key).update(data).digest();
}

function encodeObjectPath(objectKey: string): string {
  return objectKey
    .replace(/^\/+/, '')
    .split('/')
    .filter(Boolean)
    .map((segment) => encodeURIComponent(segment))
    .join('/');
}

export function sanitizeSegment(value: string, fallback = 'asset'): string {
  const cleaned = value
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80);
  return cleaned || fallback;
}

export function buildHashedAssetKey(
  fileName: string,
  folder: string | undefined,
  sha256: string,
): string {
  const ext = path.extname(fileName).toLowerCase();
  const rawStem = path.basename(fileName, ext);
  const safeStem = sanitizeSegment(rawStem, 'asset');
  const shortHash = sha256.slice(0, 12);
  const safeFolder = folder
    ? folder
        .split('/')
        .map((seg) => sanitizeSegment(seg, ''))
        .filter(Boolean)
        .join('/')
    : '';
  const leaf = `${safeStem}-${shortHash}${ext}`;
  return safeFolder ? `${safeFolder}/${leaf}` : leaf;
}

export function signSigV4Request(params: {
  method: 'PUT' | 'HEAD' | 'GET' | 'DELETE';
  config: R2Config;
  fullKey: string;
  payloadHash: string;
  contentType?: string;
  now?: Date;
}): { url: string; headers: Record<string, string> } {
  const { method, config, fullKey, payloadHash, contentType, now = new Date() } = params;
  const endpointUrl = new URL(config.endpoint);
  const encodedKey = encodeObjectPath(fullKey);
  const basePath = endpointUrl.pathname.replace(/\/+$/, '');
  const canonicalUri = `${basePath}/${encodeURIComponent(config.bucket)}/${encodedKey}`;

  const amzDate = now.toISOString().replace(/[-:]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);

  const signedHeaders: Record<string, string> = {
    host: endpointUrl.host,
    'x-amz-content-sha256': payloadHash,
    'x-amz-date': amzDate,
  };
  if (contentType) {
    signedHeaders['content-type'] = contentType;
  }

  const headerNames = Object.keys(signedHeaders).sort();
  const canonicalHeaders = headerNames.map((name) => `${name}:${signedHeaders[name]}\n`).join('');
  const canonicalRequest = [
    method,
    canonicalUri,
    '',
    canonicalHeaders,
    headerNames.join(';'),
    payloadHash,
  ].join('\n');

  const scope = `${dateStamp}/${config.region}/s3/aws4_request`;
  const stringToSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256Hex(canonicalRequest)].join('\n');
  const signingKey = hmac(
    hmac(hmac(hmac(`AWS4${config.secretAccessKey}`, dateStamp), config.region), 's3'),
    'aws4_request',
  );
  const signature = crypto.createHmac('sha256', signingKey).update(stringToSign).digest('hex');

  const url = `${endpointUrl.origin}${canonicalUri}`;
  return {
    url,
    headers: {
      ...signedHeaders,
      Authorization:
        `AWS4-HMAC-SHA256 Credential=${config.accessKeyId}/${scope}, ` +
        `SignedHeaders=${headerNames.join(';')}, Signature=${signature}`,
    },
  };
}

export function buildPublicAssetUrl(config: R2Config, fullKey: string): string | null {
  if (!config.publicBaseUrl) return null;
  return `${config.publicBaseUrl}/${encodeObjectPath(fullKey)}`;
}

async function headPublicUrl(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(10000) });
    return res.ok;
  } catch {
    return false;
  }
}

/**
 * Uploads an in-memory buffer to R2 / S3-compatible storage.
 * Returns null if R2 environment variables are not configured.
 */
export async function uploadBufferToR2(
  relativeKey: string,
  body: Buffer | Uint8Array,
  contentType: string,
  options: { config?: R2Config | null; usePrefix?: boolean; skipExisting?: boolean } = {},
): Promise<R2UploadResult | null> {
  const config = options.config !== undefined ? options.config : getR2Config();
  if (!config) return null;

  const cleanKey = relativeKey.replace(/^\/+/, '');
  const fullKey = options.usePrefix === false ? cleanKey : `${config.prefix}${cleanKey}`;
  const sha256 = sha256Hex(body);
  const publicUrl = buildPublicAssetUrl(config, fullKey);

  if (options.skipExisting && publicUrl && (await headPublicUrl(publicUrl))) {
    return {
      key: fullKey,
      url: publicUrl,
      contentType,
      size: body.byteLength,
      sha256,
      skipped: true,
    };
  }

  const { url, headers } = signSigV4Request({
    method: 'PUT',
    config,
    fullKey,
    payloadHash: sha256,
    contentType,
  });

  const response = await fetch(url, {
    method: 'PUT',
    headers,
    body: new Uint8Array(body),
    signal: AbortSignal.timeout(120_000),
  });

  if (!response.ok) {
    const detail = (await response.text().catch(() => '')).slice(0, 300);
    throw new Error(`R2 upload failed (HTTP ${response.status}): ${detail}`);
  }

  return {
    key: fullKey,
    url: publicUrl,
    contentType,
    size: body.byteLength,
    sha256,
    skipped: false,
  };
}

/**
 * Uploads a local file to R2 / S3-compatible storage using content-addressed naming
 * (or an explicit custom key). Never deletes the local source file.
 */
export async function uploadFileToR2(
  filePath: string,
  options: {
    folder?: string;
    key?: string;
    contentType?: string;
    usePrefix?: boolean;
    skipExisting?: boolean;
    verifyPublic?: boolean;
    config?: R2Config | null;
  } = {},
): Promise<R2UploadResult | null> {
  const config = options.config !== undefined ? options.config : getR2Config();
  if (!config) return null;

  const body = await fs.readFile(filePath);
  const sha256 = sha256Hex(body);
  const contentType = options.contentType || inferAssetMimeType(filePath);
  const relativeKey =
    options.key || buildHashedAssetKey(path.basename(filePath), options.folder, sha256);

  const result = await uploadBufferToR2(relativeKey, body, contentType, {
    config,
    usePrefix: options.usePrefix,
    skipExisting: options.skipExisting,
  });

  if (result && options.verifyPublic && result.url && !result.skipped) {
    const reachable = await headPublicUrl(result.url);
    if (!reachable) {
      throw new Error(`Uploaded object is not reachable at public URL: ${result.url}`);
    }
  }

  return result;
}
