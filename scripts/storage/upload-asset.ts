#!/usr/bin/env node
/**
 * Upload a local static asset (image, video, audio, PDF, archive) to Cloudflare R2 / S3.
 * Never deletes the local source file.
 *
 * Usage:
 *   pnpm asset:upload ./path/to/demo.mp4 [--folder media] [--key custom/path.mp4] [--verify]
 */
import fsSync from 'node:fs';
import path from 'node:path';
import { saveFileToLocalMedia } from '../../src/lib/storage/local-media';
import { getR2Config, uploadFileToR2 } from '../../src/lib/storage/r2';

const root = process.cwd();
if (typeof process.loadEnvFile === 'function') {
  for (const envName of ['.env.local', '.env']) {
    const envPath = path.join(root, envName);
    if (fsSync.existsSync(envPath)) process.loadEnvFile(envPath);
  }
}

function parseArgs(argv: string[]) {
  let filePath = '';
  let folder = 'uploads';
  let key: string | undefined;
  let verify = false;
  let noPrefix = false;
  let forceLocal = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: pnpm asset:upload <local-file> [--folder videos|screenshots|marketing|uploads] [--key custom/key.ext] [--local] [--no-prefix] [--verify]',
      );
      process.exit(0);
    }
    if (arg === '--verify') {
      verify = true;
      continue;
    }
    if (arg === '--no-prefix') {
      noPrefix = true;
      continue;
    }
    if (arg === '--local') {
      forceLocal = true;
      continue;
    }
    if (arg === '--folder') {
      folder = argv[++i] ?? folder;
      continue;
    }
    if (arg === '--key') {
      key = argv[++i];
      continue;
    }
    if (!filePath && !arg.startsWith('--')) {
      filePath = arg;
    }
  }

  if (!filePath) {
    throw new Error(
      'Provide a local file path, e.g.: pnpm asset:upload ./media/videos/demo.mp4 --folder videos',
    );
  }
  return { filePath: path.resolve(root, filePath), folder, key, verify, noPrefix, forceLocal };
}

try {
  const opts = parseArgs(process.argv.slice(2));
  if (!fsSync.existsSync(opts.filePath)) {
    throw new Error(`File not found: ${opts.filePath}`);
  }
  const config = opts.forceLocal ? null : getR2Config();
  if (!config) {
    const saved = await saveFileToLocalMedia(opts.filePath, { folder: opts.folder });
    console.log(JSON.stringify({ ok: true, ...saved }, null, 2));
  } else {
    const result = await uploadFileToR2(opts.filePath, {
      config,
      folder: opts.folder,
      key: opts.key,
      usePrefix: !opts.noPrefix,
      skipExisting: true,
      verifyPublic: opts.verify,
    });
    console.log(JSON.stringify({ ok: true, storage: 'r2', ...result }, null, 2));
  }
} catch (error: any) {
  console.error(`[asset:upload] Failed: ${error?.message ?? String(error)}`);
  process.exitCode = 1;
}
