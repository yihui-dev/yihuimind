import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import {
  extractSafeRemoteMediaFileName,
  isLocalRevealEnabled,
  resolveAllowedLocalFile,
} from '../../src/lib/local-reveal';
import { getRecordRevealTarget } from '../../src/components/marketing-board/board-helpers';
import type { BoardRecord } from '../../src/components/marketing-board/board-constants';

test('isLocalRevealEnabled enforces darwin, local:adapter scope and env flags', () => {
  const localActor = { scopes: ['read', 'local:adapter'] };
  const publicActor = { scopes: ['read', 'marketing:write'] };

  assert.equal(isLocalRevealEnabled(localActor, {}, 'darwin'), true);
  assert.equal(isLocalRevealEnabled(localActor, {}, 'linux'), false);
  assert.equal(
    isLocalRevealEnabled(localActor, { YIHUIMIND_LOCAL_CAPABILITIES: 'false' }, 'darwin'),
    false,
  );
  assert.equal(
    isLocalRevealEnabled(localActor, { YIHUIMIND_LOCAL_ADAPTER: 'disabled' }, 'darwin'),
    false,
  );
  assert.equal(isLocalRevealEnabled(publicActor, {}, 'darwin'), false);
  assert.equal(isLocalRevealEnabled(null, {}, 'darwin'), false);
});

test('resolveAllowedLocalFile validates allowlist, blocks traversal, symlinks and sensitive files', async () => {
  const tmpBase = await fs.mkdtemp(path.join(os.tmpdir(), 'ym-reveal-test-'));
  const workspace = path.join(tmpBase, 'workspace');
  const outside = path.join(tmpBase, 'outside');
  await fs.mkdir(path.join(workspace, 'content/docs'), { recursive: true });
  await fs.mkdir(outside, { recursive: true });

  const mdFile = path.join(workspace, 'content/docs/post.md');
  const envFile = path.join(workspace, '.env.local');
  const outsideFile = path.join(outside, 'secret.txt');
  const escapeLink = path.join(workspace, 'content/docs/escape.md');

  await fs.writeFile(mdFile, '# hello\n');
  await fs.writeFile(envFile, 'SECRET=1\n');
  await fs.writeFile(outsideFile, 'do not leak\n');
  await fs.symlink(outsideFile, escapeLink);

  try {
    // Valid relative workspace path
    const relOk = await resolveAllowedLocalFile('content/docs/post.md', {
      workspaceRoot: workspace,
      allowVolumes: false,
    });
    assert.equal(relOk.ok, true);
    if (relOk.ok) {
      assert.equal(relOk.fileName, 'post.md');
      assert.equal(relOk.kind, 'markdown');
    }

    // Valid absolute workspace path with trailing note suffix
    const absNoteOk = await resolveAllowedLocalFile(`${mdFile}（共 1 份）`, {
      workspaceRoot: workspace,
      allowVolumes: false,
    });
    assert.equal(absNoteOk.ok, true);

    // Path traversal rejected with 403
    const traversal = await resolveAllowedLocalFile('../../outside/secret.txt', {
      workspaceRoot: workspace,
      allowVolumes: false,
    });
    assert.equal(traversal.ok, false);
    if (!traversal.ok) assert.equal(traversal.status, 403);

    // Outside absolute path rejected with 403 without leaking existence
    const outsideAbs = await resolveAllowedLocalFile('/etc/passwd', {
      workspaceRoot: workspace,
      allowVolumes: true,
    });
    assert.equal(outsideAbs.ok, false);
    if (!outsideAbs.ok) assert.equal(outsideAbs.status, 403);

    // /Volumes/Macintosh HD symlink bypass rejected with 403
    const macHdBypass = await resolveAllowedLocalFile('/Volumes/Macintosh HD/etc/passwd', {
      workspaceRoot: workspace,
      allowVolumes: true,
    });
    assert.equal(macHdBypass.ok, false);
    if (!macHdBypass.ok) assert.equal(macHdBypass.status, 403);

    // Symlink escape inside workspace rejected with 403
    const symlinkEscape = await resolveAllowedLocalFile('content/docs/escape.md', {
      workspaceRoot: workspace,
      allowVolumes: false,
    });
    assert.equal(symlinkEscape.ok, false);
    if (!symlinkEscape.ok) assert.equal(symlinkEscape.status, 403);

    // Sensitive .env file rejected with 403
    const dotEnv = await resolveAllowedLocalFile('.env.local', {
      workspaceRoot: workspace,
      allowVolumes: false,
    });
    assert.equal(dotEnv.ok, false);
    if (!dotEnv.ok) assert.equal(dotEnv.status, 403);

    // Null byte rejected with 400
    const nullByte = await resolveAllowedLocalFile('content/docs/post.md\0.png', {
      workspaceRoot: workspace,
      allowVolumes: false,
    });
    assert.equal(nullByte.ok, false);
    if (!nullByte.ok) assert.equal(nullByte.status, 400);

    // Missing file inside workspace returns 404
    const missing = await resolveAllowedLocalFile('content/docs/missing.md', {
      workspaceRoot: workspace,
      allowVolumes: false,
    });
    assert.equal(missing.ok, false);
    if (!missing.ok) assert.equal(missing.status, 404);
  } finally {
    await fs.rm(tmpBase, { recursive: true, force: true });
  }
});

test('extractSafeRemoteMediaFileName validates R2 URLs and rejects unsafe names', () => {
  assert.equal(
    extractSafeRemoteMediaFileName(
      'https://cdn.example.com/social-publishing/acme-studio/2026-11-20/hf05-slides-editable-tw-16x9-v2-4k.mp4',
    ),
    'hf05-slides-editable-tw-16x9-v2-4k.mp4',
  );
  assert.equal(
    extractSafeRemoteMediaFileName(
      'https://cdn.example.com/social-publishing/nova-cli/2026-11-05/github-oss-zh-cn-1.png（共 3 张：-1/-2/-3）',
    ),
    'github-oss-zh-cn-1.png',
  );
  assert.equal(extractSafeRemoteMediaFileName('https://example.com/evil.sh'), null);
  assert.equal(extractSafeRemoteMediaFileName('https://example.com/a%27%20||%20true.mp4'), null);
  assert.equal(extractSafeRemoteMediaFileName('file:///etc/passwd'), null);
});

test('getRecordRevealTarget prioritizes local asset over markdownPath over remote R2 URL', () => {
  const base: BoardRecord = {
    recordId: 'r1',
    title: 'Demo',
    scheduledAt: null,
    platforms: ['Threads'],
  };

  assert.deepEqual(
    getRecordRevealTarget({
      ...base,
      localAssetPath: '/tmp/demo-media/acme-studio/demo.mp4',
      markdownPath: 'content/docs/acme-studio/post.md',
    }),
    {
      path: '/tmp/demo-media/acme-studio/demo.mp4',
      label: '本地素材原文件',
      fileName: 'demo.mp4',
    },
  );

  assert.deepEqual(
    getRecordRevealTarget({
      ...base,
      localAssetPath: 'https://cdn.example.com/social-publishing/acme-studio/demo.mp4',
      markdownPath: 'content/docs/acme-studio/post.md',
    }),
    {
      path: 'content/docs/acme-studio/post.md',
      label: 'Markdown 原文',
      fileName: 'post.md',
    },
  );

  assert.deepEqual(
    getRecordRevealTarget({
      ...base,
      localAssetPath: 'https://cdn.example.com/social-publishing/acme-studio/demo.mp4',
    }),
    {
      path: 'https://cdn.example.com/social-publishing/acme-studio/demo.mp4',
      label: '素材原文件',
      fileName: 'demo.mp4',
    },
  );

  assert.equal(getRecordRevealTarget(base), null);
});
