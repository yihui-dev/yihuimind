import crypto from 'node:crypto';
import path from 'node:path';
import { authenticate, checkBrowserOrigin } from '@/lib/platform/auth';
import { errorResponse } from '@/lib/platform/http';
import { requireScope } from '@/lib/platform/service';
import { resolveMediaDir, saveBufferToLocalMedia } from '@/lib/storage/local-media';
import {
  buildHashedAssetKey,
  getR2Config,
  inferAssetMimeType,
  uploadBufferToR2,
} from '@/lib/storage/r2';

export const dynamic = 'force-dynamic';

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024; // 50 MB

export async function GET(request: Request) {
  try {
    const actor = await authenticate(request);
    requireScope(actor, 'read');
    const config = getR2Config();
    return Response.json(
      {
        configured: Boolean(config),
        provider: config ? 'r2' : 'local',
        prefix: config?.prefix ?? null,
        publicBaseUrl: config?.publicBaseUrl ?? null,
        localMediaDir: path.basename(resolveMediaDir()),
        maxUploadBytes: MAX_UPLOAD_BYTES,
      },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    const actor = await authenticate(request);
    requireScope(actor, 'projects:write');
    checkBrowserOrigin(request);

    const formData = await request.formData();
    const file = formData.get('file');
    if (!(file instanceof File)) {
      return Response.json(
        { error: 'A multipart "file" field is required', code: 'MISSING_FILE' },
        { status: 400 },
      );
    }
    if (file.size === 0) {
      return Response.json(
        { error: 'Uploaded file cannot be empty', code: 'EMPTY_FILE' },
        { status: 400 },
      );
    }
    if (file.size > MAX_UPLOAD_BYTES) {
      return Response.json(
        {
          error: `File exceeds the ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB upload limit`,
          code: 'FILE_TOO_LARGE',
        },
        { status: 413 },
      );
    }

    const folderRaw = formData.get('folder');
    const folder = typeof folderRaw === 'string' && folderRaw.trim() ? folderRaw.trim() : 'uploads';
    const targetRaw = formData.get('target');
    const forceLocal = typeof targetRaw === 'string' && targetRaw.trim().toLowerCase() === 'local';
    const fileName = path.basename(file.name || 'upload.bin');
    const buffer = Buffer.from(await file.arrayBuffer());
    const contentType = file.type || inferAssetMimeType(fileName);

    const config = forceLocal ? null : getR2Config();
    if (config) {
      const sha256 = crypto.createHash('sha256').update(buffer).digest('hex');
      const relativeKey = buildHashedAssetKey(fileName, folder, sha256);
      const uploaded = await uploadBufferToR2(relativeKey, buffer, contentType, {
        config,
        skipExisting: true,
      });
      return Response.json(
        { ok: true, storage: 'r2', ...uploaded },
        { headers: { 'Cache-Control': 'no-store' } },
      );
    }

    // Zero-config fallback: store in the Git-ignored local `media/<folder>/` directory.
    const saved = await saveBufferToLocalMedia(fileName, buffer, { folder, contentType });
    return Response.json({ ok: true, ...saved }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return errorResponse(error);
  }
}
