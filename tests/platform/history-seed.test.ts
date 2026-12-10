import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '../../scripts/platform/migrate.mjs';
import { seedWorkspace } from '../../src/lib/platform/seed';
import { closeDb, withDb } from '../../src/lib/db';

const base = new URL(
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@127.0.0.1:5432/yihuimind_test',
);
if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)) {
  throw new Error('History seed tests require an isolated local PostgreSQL');
}
const dbName = `mind_history_${randomUUID().replaceAll('-', '')}`;
const adminUrl = new URL(base);
adminUrl.pathname = '/postgres';
const database = new URL(base);
database.pathname = `/${dbName}`;
process.env.DATABASE_URL = database.href;

async function admin(sql: string) {
  const client = new pg.Client({ connectionString: adminUrl.href });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}

const prefix = `history-${randomUUID()}`;
let root: string;

async function write(relative: string, value: unknown) {
  const target = path.join(root, relative);
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, JSON.stringify(value));
}

before(async () => {
  await admin(`CREATE DATABASE ${dbName}`);
  await migrate(database.href);
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'yihuimind-history-seed-'));
  await write('src/data/home-directory.json', { recentProjects: [] });
  await write('src/data/docs-projects.json', []);
  await write('src/data/documents.json', []);
  await write('src/data/marketing/schedule.json', { records: [] });
  await write('src/data/metrics/manifest.json', {});
});

after(async () => {
  await closeDb();
  await fs.rm(root, { recursive: true, force: true });
  await admin(`DROP DATABASE ${dbName}`);
});

test('historical action ledgers import safely without overwriting live rows or creating active projects', async () => {
  const sampleItems = [
    {
      id: `${prefix}-a1`,
      date: '2026-08-01',
      channel: 'x',
      title: 'Initial launch thread',
      status: 'published',
      url: 'https://x.com/demo/status/1',
    },
    {
      id: `${prefix}-a2`,
      date: '2026-08-05',
      channel: 'producthunt',
      title: 'Product Hunt launch',
      status: 'published',
      url: null,
    },
  ];
  const extraProject = `${prefix}-archived-app`;
  await write('src/data/marketing-actions/legacy-app.json', {
    version: 1,
    project: 'legacy-app',
    items: sampleItems,
  });
  await write('src/data/marketing-actions/archived-app.json', {
    project: extraProject,
    items: [
      {
        id: 'old-action',
        date: '2026-08-01',
        channel: 'x',
        title: 'Other historical action',
        status: 'published',
        url: null,
      },
    ],
  });
  await write('src/data/marketing-actions/non-ledger-snapshot.json', {
    metrics: { spend: 0 },
    dynamicActions: [],
  });

  const first = await seedWorkspace(root, { documents: false, metrics: false });
  assert.equal(first.actions, 3);
  assert.equal(first.projects, 0);
  assert.equal(first.bundles, 0);

  const rows = (
    await withDb((q) =>
      q('SELECT * FROM marketing_actions WHERE id LIKE $1 ORDER BY id', [`legacy-app:${prefix}-%`]),
    )
  ).rows;
  assert.equal(rows.length, 2);
  for (const action of sampleItems) {
    const row = rows.find((r) => r.id === `legacy-app:${action.id}`);
    assert.ok(row);
    assert.equal(row.evidence_verified, false);
    assert.equal(row.evidence.archiveRef, 'src/data/marketing-actions/legacy-app.json');
    assert.equal(row.published_url, action.url ?? null);
    assert.equal(row.status, action.status ?? 'published');
  }
  assert.equal(
    (await withDb((q) => q('SELECT id FROM marketing_actions WHERE project_id=$1', [extraProject])))
      .rows.length,
    1,
  );
  assert.equal(
    (await withDb((q) => q('SELECT id FROM projects WHERE id=$1', [extraProject]))).rows.length,
    0,
  );

  // Stale ledger cannot overwrite an action already imported into live DB
  const stale = {
    version: 1,
    project: 'legacy-app',
    items: [{ ...sampleItems[0], title: 'Stale overwrite' }, sampleItems[1]],
  };
  await write('src/data/marketing-actions/legacy-app.json', stale);
  const second = await seedWorkspace(root, { documents: false, metrics: false });
  assert.equal(second.actions, 0);
  const preserved = (
    await withDb((q) =>
      q('SELECT title FROM marketing_actions WHERE id=$1', [`legacy-app:${sampleItems[0].id}`]),
    )
  ).rows[0];
  assert.equal(preserved.title, sampleItems[0].title);
});
