import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { GET as getLocalAsset } from '../../src/app/api/assets/local/[...path]/route';
import { GET as getUploadStatus, POST as postUpload } from '../../src/app/api/assets/upload/route';
import {
  resolveSafeLocalMediaPath,
  saveBufferToLocalMedia,
} from '../../src/lib/storage/local-media';
import {
  getR2Config,
  signSigV4Request,
  uploadBufferToR2,
  uploadFileToR2,
} from '../../src/lib/storage/r2';

let mockServer: http.Server;
let mockPort = 0;
const storedObjects = new Map<
  string,
  { body: Buffer; contentType: string; auth: string; sha256: string }
>();
let tmpDir = '';

before(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yihuimind-storage-test-'));
  mockServer = http.createServer(async (req, res) => {
    const reqPath = req.url ?? '/';
    if (req.method === 'PUT') {
      const chunks: Buffer[] = [];
      for await (const chunk of req) chunks.push(Buffer.from(chunk));
      const body = Buffer.concat(chunks);
      storedObjects.set(reqPath, {
        body,
        contentType: String(req.headers['content-type'] ?? ''),
        auth: String(req.headers.authorization ?? ''),
        sha256: String(req.headers['x-amz-content-sha256'] ?? ''),
      });
      res.writeHead(200);
      res.end('ok');
      return;
    }
    if (req.method === 'HEAD') {
      // Public URL checks strip `/<bucket>` prefix in mock; match either full path or suffix.
      const exists =
        storedObjects.has(reqPath) || [...storedObjects.keys()].some((k) => k.endsWith(reqPath));
      res.writeHead(exists ? 200 : 404);
      res.end();
      return;
    }
    res.writeHead(405);
    res.end();
  });
  await new Promise<void>((resolve) => {
    mockServer.listen(0, '127.0.0.1', () => {
      const addr = mockServer.address();
      mockPort = typeof addr === 'object' && addr ? addr.port : 0;
      resolve();
    });
  });
});

after(async () => {
  await new Promise<void>((resolve) => mockServer.close(() => resolve()));
  if (tmpDir) await fs.rm(tmpDir, { recursive: true, force: true });
});

test('media/ heavy folders are ignored by Git while placeholders and README remain tracked', () => {
  const mustIgnore = [
    'media/videos/demo-4k.mp4',
    'media/screenshots/home-preview.png',
    'media/marketing/launch-reel.mov',
    'media/uploads/temp-capture.webp',
    'media/custom-folder/archive.zip',
  ];
  for (const rel of mustIgnore) {
    const out = execFileSync('git', ['check-ignore', rel], { encoding: 'utf8' }).trim();
    assert.equal(out, rel, `Expected ${rel} to be ignored by .gitignore`);
  }

  const mustKeep = [
    'media/README.md',
    'media/videos/.gitkeep',
    'media/screenshots/.gitkeep',
    'media/marketing/.gitkeep',
    'media/uploads/.gitkeep',
  ];
  for (const rel of mustKeep) {
    assert.throws(
      () => execFileSync('git', ['check-ignore', rel], { stdio: 'pipe' }),
      `Expected ${rel} NOT to be ignored by .gitignore`,
    );
  }
});

test('getR2Config handles unset, Cloudflare R2, custom S3 endpoint, and rejects plain HTTP remote', () => {
  assert.equal(getR2Config({}), null);

  const cf = getR2Config({
    R2_ACCOUNT_ID: 'acct123',
    R2_ACCESS_KEY_ID: 'key1',
    R2_SECRET_ACCESS_KEY: 'secret1',
    R2_BUCKET: 'my-bucket',
    R2_PUBLIC_BASE_URL: 'https://static.example.com/',
  });
  assert.ok(cf);
  assert.equal(cf.endpoint, 'https://acct123.r2.cloudflarestorage.com');
  assert.equal(cf.region, 'auto');
  assert.equal(cf.prefix, 'yihuimind/');
  assert.equal(cf.publicBaseUrl, 'https://static.example.com');

  const custom = getR2Config({
    R2_ENDPOINT: 'https://s3.us-east-1.amazonaws.com/',
    R2_REGION: 'us-east-1',
    R2_ACCESS_KEY_ID: 'key2',
    R2_SECRET_ACCESS_KEY: 'secret2',
    R2_BUCKET: 'assets',
    R2_PREFIX: '/custom/sub',
  });
  assert.ok(custom);
  assert.equal(custom.endpoint, 'https://s3.us-east-1.amazonaws.com');
  assert.equal(custom.region, 'us-east-1');
  assert.equal(custom.prefix, 'custom/sub/');

  assert.throws(
    () =>
      getR2Config({
        R2_ENDPOINT: 'http://remote.example.com',
        R2_ACCESS_KEY_ID: 'k',
        R2_SECRET_ACCESS_KEY: 's',
        R2_BUCKET: 'b',
      }),
    /must use HTTPS/,
  );
});

test('SigV4 uploadBufferToR2 and uploadFileToR2 upload, sign, verify, and skip duplicates', async () => {
  const config = getR2Config({
    R2_ENDPOINT: `http://127.0.0.1:${mockPort}`,
    R2_REGION: 'auto',
    R2_ACCESS_KEY_ID: 'test-access',
    R2_SECRET_ACCESS_KEY: 'test-secret',
    R2_BUCKET: 'yihuimind-bucket',
    R2_PREFIX: 'assets/',
    R2_PUBLIC_BASE_URL: `http://127.0.0.1:${mockPort}`,
  })!;

  const signed = signSigV4Request({
    method: 'PUT',
    config,
    fullKey: 'assets/hello.txt',
    payloadHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    contentType: 'text/plain',
    now: new Date('2026-12-10T00:00:00.000Z'),
  });
  assert.match(
    signed.headers.Authorization,
    /^AWS4-HMAC-SHA256 Credential=test-access\/20261210\/auto\/s3\/aws4_request/,
  );

  const buf = Buffer.from('hello yihuimind static asset');
  const first = await uploadBufferToR2('screenshots/demo.txt', buf, 'text/plain', {
    config,
    skipExisting: true,
  });
  assert.ok(first);
  assert.equal(first.skipped, false);
  assert.equal(first.key, 'assets/screenshots/demo.txt');
  assert.equal(first.url, `http://127.0.0.1:${mockPort}/assets/screenshots/demo.txt`);

  const stored = storedObjects.get('/yihuimind-bucket/assets/screenshots/demo.txt');
  assert.ok(stored);
  assert.equal(stored.body.toString('utf8'), 'hello yihuimind static asset');
  assert.match(stored.auth, /^AWS4-HMAC-SHA256 /);

  // Second call with skipExisting skips re-upload via HEAD check
  const second = await uploadBufferToR2('screenshots/demo.txt', buf, 'text/plain', {
    config,
    skipExisting: true,
  });
  assert.equal(second?.skipped, true);

  // uploadFileToR2 from disk + verifyPublic
  const localFile = path.join(tmpDir, 'sample-video.mp4');
  await fs.writeFile(localFile, Buffer.from('fake-mp4-bytes-1234567890'));
  const fileRes = await uploadFileToR2(localFile, {
    config,
    folder: 'videos',
    verifyPublic: true,
  });
  assert.ok(fileRes);
  assert.equal(fileRes.contentType, 'video/mp4');
  assert.ok(fileRes.key.startsWith('assets/videos/sample-video-'));
  assert.ok(fileRes.url?.endsWith('.mp4'));
});

test('local media fallback saves safely, blocks traversal/symlinks, and supports HTTP Range streaming', async () => {
  const mediaRoot = path.join(tmpDir, 'local-media');
  const saved = await saveBufferToLocalMedia(
    'screen recording.mp4',
    Buffer.from('0123456789abcdef'),
    {
      folder: 'videos',
      mediaRoot,
    },
  );
  assert.equal(saved.storage, 'local');
  assert.ok(saved.url.startsWith('/api/assets/local/videos/screen-recording-'));
  assert.equal(saved.contentType, 'video/mp4');

  const safe = await resolveSafeLocalMediaPath(saved.key.split('/'), mediaRoot);
  assert.ok(safe);

  // Block path traversal and symlink escape
  assert.equal(await resolveSafeLocalMediaPath(['..', 'secret.txt'], mediaRoot), null);
  assert.equal(await resolveSafeLocalMediaPath(['.env'], mediaRoot), null);
  const outsideFile = path.join(tmpDir, 'outside.txt');
  await fs.writeFile(outsideFile, 'secret');
  const escapingLink = path.join(mediaRoot, 'videos', 'escape.txt');
  await fs.symlink(outsideFile, escapingLink);
  assert.equal(await resolveSafeLocalMediaPath(['videos', 'escape.txt'], mediaRoot), null);

  // Test HTTP upload & serving routes end-to-end (local fallback + R2 mode)
  const prevEnv = {
    YIHUIMIND_AUTH_MODE: process.env.YIHUIMIND_AUTH_MODE,
    YIHUIMIND_BIND_HOST: process.env.YIHUIMIND_BIND_HOST,
    YIHUIMIND_MEDIA_DIR: process.env.YIHUIMIND_MEDIA_DIR,
    R2_ACCOUNT_ID: process.env.R2_ACCOUNT_ID,
    R2_ENDPOINT: process.env.R2_ENDPOINT,
    R2_ACCESS_KEY_ID: process.env.R2_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY: process.env.R2_SECRET_ACCESS_KEY,
    R2_BUCKET: process.env.R2_BUCKET,
    R2_PUBLIC_BASE_URL: process.env.R2_PUBLIC_BASE_URL,
  };
  try {
    process.env.YIHUIMIND_AUTH_MODE = 'none';
    process.env.YIHUIMIND_BIND_HOST = '127.0.0.1';
    process.env.YIHUIMIND_MEDIA_DIR = mediaRoot;
    delete process.env.R2_ACCOUNT_ID;
    delete process.env.R2_ENDPOINT;
    delete process.env.R2_ACCESS_KEY_ID;
    delete process.env.R2_SECRET_ACCESS_KEY;
    delete process.env.R2_BUCKET;
    delete process.env.R2_PUBLIC_BASE_URL;

    // 1. Local status + upload fallback
    const statusLocal = await (
      await getUploadStatus(new Request('http://127.0.0.1:4400/api/assets/upload'))
    ).json();
    assert.equal(statusLocal.configured, false);
    assert.equal(statusLocal.provider, 'local');

    const form = new FormData();
    form.append('file', new File([Buffer.from('abcdefghij')], 'clip.mp4', { type: 'video/mp4' }));
    form.append('folder', 'marketing');
    const uploadLocalRes = await postUpload(
      new Request('http://127.0.0.1:4400/api/assets/upload', {
        method: 'POST',
        headers: { Origin: 'http://127.0.0.1:4400' },
        body: form,
      }),
    );
    assert.equal(uploadLocalRes.status, 200);
    const localJson = await uploadLocalRes.json();
    assert.equal(localJson.storage, 'local');
    assert.ok(localJson.url.startsWith('/api/assets/local/marketing/clip-'));

    // Range request (206 Partial Content) on uploaded local video
    const segments = localJson.key.split('/');
    const rangeRes = await getLocalAsset(
      new Request(`http://127.0.0.1:4400${localJson.url}`, {
        headers: { Range: 'bytes=2-5' },
      }),
      { params: Promise.resolve({ path: segments }) },
    );
    assert.equal(rangeRes.status, 206);
    assert.equal(rangeRes.headers.get('content-range'), 'bytes 2-5/10');
    assert.equal(await rangeRes.text(), 'cdef');

    // 2. R2 mode via POST /api/assets/upload
    process.env.R2_ENDPOINT = `http://127.0.0.1:${mockPort}`;
    process.env.R2_ACCESS_KEY_ID = 'ak';
    process.env.R2_SECRET_ACCESS_KEY = 'sk';
    process.env.R2_BUCKET = 'yihuimind-bucket';
    process.env.R2_PUBLIC_BASE_URL = `http://127.0.0.1:${mockPort}`;

    const formR2 = new FormData();
    formR2.append(
      'file',
      new File([Buffer.from('png-bytes')], 'banner.png', { type: 'image/png' }),
    );
    formR2.append('folder', 'screenshots');
    const uploadR2Res = await postUpload(
      new Request('http://127.0.0.1:4400/api/assets/upload', {
        method: 'POST',
        headers: { Origin: 'http://127.0.0.1:4400' },
        body: formR2,
      }),
    );
    assert.equal(uploadR2Res.status, 200);
    const r2Json = await uploadR2Res.json();
    assert.equal(r2Json.storage, 'r2');
    assert.ok(r2Json.url.startsWith(`http://127.0.0.1:${mockPort}/yihuimind/screenshots/banner-`));
  } finally {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
});
