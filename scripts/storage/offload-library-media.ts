#!/usr/bin/env node
/**
 * Offload heavy binary assets registered in src/data/documents.json (video, audio,
 * image, pdf, archive) to Cloudflare R2 / S3-compatible storage and record their remoteUrl.
 *
 * Dry-run by default. Pass --apply to actually upload and update documents.json.
 * Pass --keep-local with --apply if you want to keep local copies on disk.
 *
 * Usage:
 *   pnpm asset:offload --min-mb 2
 *   pnpm asset:offload --min-mb 2 --apply
 *   pnpm asset:offload --min-mb 2 --apply --keep-local
 */
import crypto from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { closeDb, withTransaction } from '../../src/lib/db';
import { resolveDbConfig } from '../../src/lib/platform/config';
import { findActiveLocalBridge, invokeViaHttp } from '../../src/lib/platform/local-bridge';
import { indexDocument } from '../../src/lib/platform/seed';
import { getR2Config, inferAssetMimeType, uploadFileToR2 } from '../../src/lib/storage/r2';

const root = process.cwd();
if (typeof process.loadEnvFile === 'function') {
  for (const envName of ['.env.local', '.env']) {
    const envPath = path.join(root, envName);
    if (fsSync.existsSync(envPath)) process.loadEnvFile(envPath);
  }
}

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log('Usage: pnpm asset:offload [--min-mb 2] [--apply] [--keep-local]');
  process.exit(0);
}

const apply = args.includes('--apply');
const keepLocal = args.includes('--keep-local');
const minMbIdx = args.indexOf('--min-mb');
const minMb = minMbIdx >= 0 ? Number(args[minMbIdx + 1]) || 2 : 2;
const thresholdBytes = minMb * 1024 * 1024;
const BINARY_FORMATS = new Set(['video', 'audio', 'image', 'pdf', 'archive']);

const config = getR2Config();
if (!config) {
  console.error(
    '[asset:offload] R2/S3 is not configured. Set R2_ACCOUNT_ID (or R2_ENDPOINT), R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET, and R2_PUBLIC_BASE_URL in .env.local.',
  );
  process.exit(1);
}
if (!config.publicBaseUrl) {
  console.error(
    '[asset:offload] R2_PUBLIC_BASE_URL is required so documents.json can record public remoteUrl links.',
  );
  process.exit(1);
}

const documentsPath = path.join(root, 'src/data/documents.json');
const documents = JSON.parse(await fs.readFile(documentsPath, 'utf8')) as Record<string, any>[];

type Target = { doc: Record<string, any>; absolute: string; size: number; ext: string };
const targets: Target[] = [];

for (const doc of documents) {
  if (doc.remoteUrl || !doc.sourcePath) continue;
  const ext = path.extname(String(doc.sourcePath)).toLowerCase();
  const format = String(doc.format ?? '');
  const mime = inferAssetMimeType(String(doc.sourcePath));
  if (!BINARY_FORMATS.has(format) && mime === 'application/octet-stream') continue;
  const absolute = path.resolve(root, String(doc.sourcePath));
  if (!fsSync.existsSync(absolute)) continue;
  const { size } = await fs.stat(absolute);
  if (size < thresholdBytes) continue;
  targets.push({ doc, absolute, size, ext });
}

targets.sort((a, b) => b.size - a.size);
const totalBytes = targets.reduce((acc, item) => acc + item.size, 0);
console.log(
  `[asset:offload] ${apply ? 'APPLY' : 'DRY-RUN'}: threshold=${minMb} MB, matched=${targets.length} file(s), total=${(totalBytes / 1048576).toFixed(1)} MB`,
);

let migrated = 0;
const updatedDocIds: string[] = [];

for (const { doc, absolute, size, ext } of targets) {
  const hash = crypto
    .createHash('sha256')
    .update(await fs.readFile(absolute))
    .digest('hex')
    .slice(0, 12);
  const key = `library/${doc.id}-${hash}${ext}`;
  const previewUrl = `${config.publicBaseUrl}/${config.prefix}${key}`;
  console.log(
    `  ${(size / 1048576).toFixed(1).padStart(7)} MB  ${doc.sourcePath} -> ${previewUrl}`,
  );
  if (!apply) continue;

  const uploaded = await uploadFileToR2(absolute, {
    config,
    key,
    skipExisting: true,
    verifyPublic: true,
  });
  if (!uploaded?.url) {
    throw new Error(`Upload succeeded without public URL for ${doc.sourcePath}`);
  }
  doc.remoteUrl = uploaded.url;
  if (!keepLocal) {
    await fs.rm(absolute);
  }
  migrated++;
  updatedDocIds.push(String(doc.id));
}

if (apply && migrated > 0) {
  await fs.writeFile(documentsPath, `${JSON.stringify(documents, null, 2)}\n`);
  // Refresh search index in active DB (supports both local PGlite and PostgreSQL)
  const dbConfig = resolveDbConfig();
  let bridged = false;
  if (dbConfig.mode === 'local' && dbConfig.dataDir) {
    const bridge = await findActiveLocalBridge(dbConfig.dataDir);
    if (bridge) {
      for (const docId of updatedDocIds) {
        await invokeViaHttp(bridge, 'index_document', { docId });
      }
      bridged = true;
    }
  }
  if (!bridged) {
    try {
      await withTransaction(async (q) => {
        await q('SELECT pg_advisory_xact_lock(73629419)');
        for (const doc of documents) {
          if (updatedDocIds.includes(String(doc.id))) {
            await indexDocument(q, root, doc);
          }
        }
      });
    } finally {
      await closeDb();
    }
  }
  console.log(
    `[asset:offload] Done: ${migrated} asset(s) uploaded to R2/S3, documents.json updated${keepLocal ? ' (local copies kept)' : ' (local copies removed)'}.`,
  );
} else if (!apply) {
  console.log(
    '[asset:offload] Dry-run only. Re-run with --apply to upload and update documents.json.',
  );
}
