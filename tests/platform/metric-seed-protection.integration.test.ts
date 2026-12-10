import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '../../scripts/platform/migrate.mjs';
import { importMetricBundle, seedWorkspace } from '../../src/lib/platform/seed';
import { service } from '../../src/lib/platform/service';
import { withDb, withTransaction, closeDb } from '../../src/lib/db';

const base = new URL(
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@127.0.0.1:5432/yihuimind_test',
);
if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
  throw new Error('Metric seed tests require a disposable loopback PostgreSQL');
const dbName = `mind_metric_seed_${randomUUID().replaceAll('-', '')}`;
const adminUrl = new URL(base);
adminUrl.pathname = '/postgres';
const database = new URL(base);
database.pathname = `/${dbName}`;
process.env.DATABASE_URL = database.href;
const actor = { id: 'metric-seed-collector', scopes: ['read', 'metrics:write'] };
let root: string;
async function admin(sql: string) {
  const client = new pg.Client({ connectionString: adminUrl.href });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}
async function write(relative: string, value: unknown) {
  const file = path.join(root, relative);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify(value));
}
before(async () => {
  await admin(`CREATE DATABASE ${dbName}`);
  await migrate(database.href);
  root = await fs.mkdtemp(path.join(os.tmpdir(), 'mind-metric-seed-'));
  await write('src/data/home-directory.json', { recentProjects: [] });
  await write('src/data/docs-projects.json', []);
  await write('src/data/documents.json', []);
  await write('src/data/marketing/schedule.json', { records: [] });
  await write('src/data/metrics/manifest.json', {});
  await write('src/data/metrics/acme-studio/oa-daily.json', {
    source: 'openanalytics',
    timezone: 'UTC',
    rows: [{ date: '2026-11-01', visitors: 5 }],
  });
});
after(async () => {
  await closeDb();
  await fs.rm(root, { recursive: true, force: true });
  await admin(`DROP DATABASE ${dbName}`);
});
async function snapshot() {
  return withDb(async (q) => ({
    bundles: (await q('SELECT * FROM metric_bundles ORDER BY project_id,bundle_key')).rows,
    points: (await q('SELECT * FROM metric_points ORDER BY series_id,date')).rows,
    runs: (await q('SELECT * FROM ingestion_runs ORDER BY id')).rows,
    events: (await q('SELECT * FROM change_events ORDER BY id')).rows,
  }));
}

test('replaying a stale seed preserves newer collector bundles, normalized points, versions and audit history', async () => {
  const initial = await seedWorkspace(root, { documents: false });
  assert.equal(initial.bundles, 1);
  const newer = {
    source: 'openanalytics',
    timezone: 'UTC',
    rows: [
      { date: '2026-11-01', visitors: 8 },
      { date: '2026-11-02', visitors: 12 },
    ],
  };
  const imported = await service(
    'import_metric_bundle',
    {
      projectId: 'acme-studio',
      bundleKey: 'oa-daily',
      payload: newer,
      archiveRef: 'private://collector/newer.json',
      expectedVersion: 1,
      correctionReason: 'provider extended and restated its daily export',
      idempotencyKey: randomUUID(),
    },
    actor,
  );
  assert.equal(imported.version, 2);
  assert.equal(imported.changed, true);
  await service(
    'ingest_metrics',
    {
      projectId: 'acme-studio',
      source: 'openanalytics',
      timezone: 'UTC',
      archiveRef: 'private://collector/point-correction.json',
      correctionReason: 'corrected provider event',
      points: [{ metric: 'oa-daily.visitors', date: '2026-11-01', value: 9, expectedVersion: 2 }],
      idempotencyKey: randomUUID(),
    },
    actor,
  );
  const before = await snapshot();
  const repeated = await seedWorkspace(root, { documents: false });
  assert.equal(repeated.bundles, 0);
  assert.deepEqual(await snapshot(), before);
  const runtime = await service('query_dashboard', { projectId: 'acme-studio' }, actor);
  assert.equal(
    runtime.bundles['acme-studio']['oa-daily'].rows.find((row: any) => row.date === '2026-11-01')
      .visitors,
    9,
  );
  assert.equal(
    runtime.bundles['acme-studio']['oa-daily'].rows.find((row: any) => row.date === '2026-11-02')
      .visitors,
    12,
  );

  const correction = {
    ...newer,
    rows: [
      { date: '2026-11-01', visitors: 11 },
      { date: '2026-11-02', visitors: 12 },
    ],
  };
  await assert.rejects(
    service(
      'import_metric_bundle',
      {
        projectId: 'acme-studio',
        bundleKey: 'oa-daily',
        payload: correction,
        archiveRef: 'private://collector/corrected.json',
        expectedVersion: 1,
        correctionReason: 'confirmed provider restatement',
        idempotencyKey: randomUUID(),
      },
      actor,
    ),
    (error: any) => error.code === 'version_conflict',
  );
  const changed = await service(
    'import_metric_bundle',
    {
      projectId: 'acme-studio',
      bundleKey: 'oa-daily',
      payload: correction,
      archiveRef: 'private://collector/corrected.json',
      expectedVersion: 2,
      correctionReason: 'confirmed provider restatement',
      idempotencyKey: randomUUID(),
    },
    actor,
  );
  assert.equal(changed.version, 3);
  assert.equal(changed.changed, true);
  const corrected = await service(
    'query_metrics',
    { projectId: 'acme-studio', metric: 'oa-daily.visitors' },
    actor,
  );
  assert.equal(corrected.items.find((point: any) => point.date === '2026-11-01').value, 11);
  const event = (
    await withDb((q) =>
      q(
        "SELECT after_value FROM change_events WHERE action='correct_metric_point' AND after_value->>'correctionReason'=$1",
        ['confirmed provider restatement'],
      ),
    )
  ).rows;
  assert.equal(event.length, 1);
});

test('a bundle replacement needs both its current expected version and an explicit nonempty correction reason', async () => {
  const replacement = {
    source: 'openanalytics',
    timezone: 'UTC',
    rows: [{ date: '2026-11-01', visitors: 50 }],
  };
  const before = await snapshot();
  assert.equal(
    await withTransaction((q) =>
      importMetricBundle(
        q,
        'acme-studio',
        'oa-daily',
        replacement,
        'private://unversioned.json',
        {},
        { correctionReason: 'reason alone is insufficient' },
      ),
    ),
    false,
  );
  await assert.rejects(
    withTransaction((q) =>
      importMetricBundle(
        q,
        'acme-studio',
        'oa-daily',
        replacement,
        'private://missing-reason.json',
        {},
        { expectedVersion: 3 },
      ),
    ),
    (error: any) => error.code === 'correction_reason_required',
  );
  await assert.rejects(
    withTransaction((q) =>
      importMetricBundle(
        q,
        'acme-studio',
        'oa-daily',
        replacement,
        'private://empty-reason.json',
        {},
        { expectedVersion: 3, correctionReason: '  ' },
      ),
    ),
    (error: any) => error.code === 'correction_reason_required',
  );
  assert.deepEqual(await snapshot(), before);
});
