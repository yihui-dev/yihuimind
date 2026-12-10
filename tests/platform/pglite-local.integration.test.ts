import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { after, before, test } from 'node:test';
import { closeDb, getDbMode, queryDb, withDb } from '../../src/lib/db';
import { resolveDbConfig } from '../../src/lib/platform/config';
import { invalidateHomeCache, service } from '../../src/lib/platform/service';

const actor = {
  id: 'pglite-test',
  scopes: ['read', 'projects:write', 'marketing:write', 'metrics:write', 'sync:write'],
};

let tmpDir = '';
const savedEnv = {
  DATABASE_URL: process.env.DATABASE_URL,
  YIHUIMIND_DB_MODE: process.env.YIHUIMIND_DB_MODE,
  YIHUIMIND_DATA_DIR: process.env.YIHUIMIND_DATA_DIR,
  YIHUIMIND_AUTO_BOOTSTRAP: process.env.YIHUIMIND_AUTO_BOOTSTRAP,
  NODE_ENV: process.env.NODE_ENV,
};

before(async () => {
  await closeDb();
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'yihuimind-pglite-test-'));
  delete process.env.YIHUIMIND_DB_MODE;
  delete process.env.YIHUIMIND_DATA_DIR;
  process.env.DATABASE_URL = `pglite://${path.join(tmpDir, 'pgdata')}`;
  process.env.YIHUIMIND_AUTO_BOOTSTRAP = 'true';
  (process.env as Record<string, string | undefined>).NODE_ENV = 'development';
});

after(async () => {
  await closeDb();
  for (const [k, v] of Object.entries(savedEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  if (tmpDir) {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('resolveDbConfig defaults to local PGlite and switches cleanly to PostgreSQL', () => {
  const prevUrl = process.env.DATABASE_URL;
  const prevMode = process.env.YIHUIMIND_DB_MODE;
  const prevDir = process.env.YIHUIMIND_DATA_DIR;
  try {
    delete process.env.DATABASE_URL;
    delete process.env.YIHUIMIND_DB_MODE;
    delete process.env.YIHUIMIND_DATA_DIR;

    const defaultCfg = resolveDbConfig();
    assert.equal(defaultCfg.mode, 'local');
    assert.equal(defaultCfg.isMemory, false);
    assert.ok(defaultCfg.dataDir?.endsWith(path.join('.yihuimind-data', 'pgdata')));

    const memCfg = resolveDbConfig('memory://');
    assert.equal(memCfg.mode, 'local');
    assert.equal(memCfg.isMemory, true);

    const pgCfg = resolveDbConfig('postgresql://yihuimind:yihuimind@127.0.0.1:5432/yihuimind');
    assert.equal(pgCfg.mode, 'postgres');
    assert.equal(pgCfg.autoBootstrap, false);

    process.env.YIHUIMIND_DB_MODE = 'postgres';
    assert.throws(() => resolveDbConfig(''), /DATABASE_URL.*required/);

    process.env.YIHUIMIND_DB_MODE = 'local';
    const forcedLocal = resolveDbConfig('postgresql://ignored@127.0.0.1:5432/yihuimind');
    assert.equal(forcedLocal.mode, 'local');
  } finally {
    if (prevUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = prevUrl;
    if (prevMode === undefined) delete process.env.YIHUIMIND_DB_MODE;
    else process.env.YIHUIMIND_DB_MODE = prevMode;
    if (prevDir === undefined) delete process.env.YIHUIMIND_DATA_DIR;
    else process.env.YIHUIMIND_DATA_DIR = prevDir;
  }
});

test('local PGlite auto-migrates, seeds starter workspace, and runs full platform features', async () => {
  assert.equal(getDbMode(), 'local');

  // First query triggers automatic schema migration + starter workspace seeding
  const home = await service('get_home', {}, actor);
  assert.ok(home.projects.length >= 2, 'Expected starter projects to be auto-seeded');
  assert.ok(home.documents.length >= 3, 'Expected starter documents to be auto-seeded');

  const migrations = await queryDb<{ version: string }>(
    'SELECT version FROM schema_migrations ORDER BY version',
  );
  assert.equal(migrations.rows.length, 7);

  // GIN search (English + CJK)
  const searchEn = await service('search_documents', { q: 'YihuiMind', pageSize: 10 }, actor);
  assert.ok(searchEn.items.length >= 1, 'Expected YihuiMind docs in GIN search');

  // Create mainline task + optimistic lock check
  const created = await service(
    'create_mainline_task',
    {
      taskDate: '2026-12-10',
      title: 'Verify PGlite zero-install mode',
      projectTag: 'YihuiMind',
      scope: 'personal',
      expectedVersion: 0,
      idempotencyKey: randomUUID(),
    },
    actor,
  );
  assert.equal(created.version, 1);

  await assert.rejects(
    service(
      'update_mainline_task',
      { id: created.id, title: 'Stale write', expectedVersion: 99, idempotencyKey: randomUUID() },
      actor,
    ),
    (err: any) => err.code === 'version_conflict',
  );

  // Marketing list (previously used getPool inside withDb — must NOT deadlock under PGlite lock!)
  const posts = await service('list_marketing_posts', { pageSize: 20 }, actor);
  assert.ok(posts.items.length >= 1, 'Expected seeded marketing posts');

  // SAVEPOINT dry-run preview must NOT persist mutations
  const candidate = posts.items.find(
    (p: any) =>
      Array.isArray(p.deliveries) &&
      p.deliveries.length > 0 &&
      p.deliveries.every((d: any) => d.scheduledAt && d.status !== 'published'),
  );
  assert.ok(candidate, 'Expected at least one schedulable seeded marketing post');
  const previewRes = await service(
    'reschedule_marketing_posts',
    {
      items: [{ id: candidate.id, expectedVersion: candidate.version }],
      shiftDays: 3,
      preview: true,
    },
    actor,
  );
  assert.equal(previewRes.preview, true);
  const postAfterPreview = await service('get_marketing_post', { id: candidate.id }, actor);
  assert.equal(postAfterPreview.version, candidate.version);

  // Concurrent reads + writes through FIFO mutex must succeed cleanly
  const [dash, list1, list2, created2] = await Promise.all([
    service('query_dashboard', {}, actor),
    service('list_mainline_tasks', { from: '2026-12-07', to: '2026-12-13' }, actor),
    service('list_projects', { pageSize: 50 }, actor),
    service(
      'create_mainline_task',
      {
        taskDate: '2026-12-10',
        title: 'Concurrent PGlite write check',
        expectedVersion: 0,
        idempotencyKey: randomUUID(),
      },
      actor,
    ),
  ]);
  assert.ok(Object.keys(dash.bundles).length >= 1);
  assert.ok(list1.items.some((t: any) => t.id === created.id));
  assert.ok(list2.items.length >= 2);
  assert.equal(created2.version, 1);

  // Persistence across full closeDb() + reopen without re-seeding
  await closeDb();
  invalidateHomeCache();
  const reopened = await service('list_mainline_tasks', { date: '2026-12-10' }, actor);
  assert.ok(reopened.items.some((t: any) => t.id === created.id));
  assert.ok(reopened.items.some((t: any) => t.id === created2.id));

  const countAfterReopen = await withDb((q) =>
    q<{ c: number }>('SELECT count(*)::int AS c FROM schema_migrations'),
  );
  assert.equal(countAfterReopen.rows[0].c, 7);
});
