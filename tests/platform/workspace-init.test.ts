import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { timelineStoreSchema } from '../../src/lib/timeline-types';

const repo = fileURLToPath(new URL('../../', import.meta.url));

test('workspace:init leaves a valid workspace and keeps the config types and language', async () => {
  const root = await mkdtemp(path.join(os.tmpdir(), 'ym-init-'));
  try {
    for (const item of ['content', 'src/data', 'yihuimind.config.ts'])
      await cp(path.join(repo, item), path.join(root, item), { recursive: true });
    const args = ['--name', 'AlexMind', '--project', 'My SaaS', '--slug', 'my-saas', '--yes'];
    await promisify(execFile)(
      process.execPath,
      ['--import', 'tsx', path.join(repo, 'scripts/workspace-init.ts'), '--root', root, ...args],
      { cwd: repo },
    );
    const read = (file: string) => readFile(path.join(root, file), 'utf8');
    timelineStoreSchema.parse(JSON.parse(await read('src/data/timeline/entries.json')));

    const marker = 'export const yihuimindConfig';
    const before = await readFile(path.join(repo, 'yihuimind.config.ts'), 'utf8');
    const after = await read('yihuimind.config.ts');
    assert.equal(after.split(marker)[0], before.split(marker)[0]);
    assert.match(after, /name: 'AlexMind'/);
    assert.equal(/language: '.*'/.exec(after)?.[0], /language: '.*'/.exec(before)?.[0]);
    assert.doesNotMatch(await read('content/docs/index.md'), /acme-studio|nova-cli/);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
