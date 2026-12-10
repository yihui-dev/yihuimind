import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { migrate } from '../../scripts/platform/migrate.mjs';
import { withDb, closeDb } from '../../src/lib/db';
import { service, stableHash } from '../../src/lib/platform/service';
import { canonicalPost } from '../../src/lib/platform/sync';
import { seedWorkspace } from '../../src/lib/platform/seed';

const base = new URL(
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@127.0.0.1:5432/yihuimind_test',
);
if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)) {
  throw new Error('Tests may only use disposable loopback PostgreSQL');
}
const name = `mind_publication_${randomUUID().replaceAll('-', '')}`;
const admin = new URL(base);
admin.pathname = '/postgres';
const database = new URL(base);
database.pathname = `/${name}`;
process.env.DATABASE_URL = database.href;

const actor = { id: 'publication-sync-tests', scopes: ['read', 'marketing:write', 'sync:write'] };
const key = () => randomUUID();

before(async () => {
  const client = new pg.Client({ connectionString: admin.href });
  await client.connect();
  await client.query(`CREATE DATABASE ${name}`);
  await client.end();
  await migrate(database.href);
});

after(async () => {
  await closeDb();
  const client = new pg.Client({ connectionString: admin.href });
  await client.connect();
  await client.query(`DROP DATABASE ${name}`);
  await client.end();
});

const get = (id: string) => service('get_marketing_post', { id }, actor);
const pull = (records: any[]) =>
  service('sync_pull', { provider: 'external', records, idempotencyKey: key() }, actor);
const record = (post: any, fields = canonicalPost(post)) => ({
  externalId: post.id,
  entityId: post.id,
  expectedVersion: post.version,
  fields,
});
const create = (title: string) =>
  service(
    'create_marketing_post',
    {
      projectId: 'acme-studio',
      title,
      body: 'original',
      expectedVersion: 0,
      idempotencyKey: key(),
      deliveries: [{ platform: 'X', scheduledAt: '2026-11-19T05:00:00Z' }],
    },
    actor,
  );

test('an unverified publication label keeps its claim while valid fields and other records in the batch still synchronize', async () => {
  const a = await create('publication A');
  const b = await create('publication B');
  await pull([record(a), record(b)]);
  const statusField = `delivery:${a.deliveries[0].id}:status`;
  const result = await pull([
    record(a, {
      ...canonicalPost(a),
      body: 'external edit',
      status: 'published',
      [statusField]: 'published',
    }),
    record(b, { ...canonicalPost(b), title: 'valid edit in same batch' }),
  ]);
  assert.deepEqual(result.items[0].conflicts.sort(), ['status', statusField].sort());
  assert.deepEqual(result.items[1].conflicts, []);
  const latest = await get(a.id);
  assert.equal(latest.body, 'external edit');
  assert.equal(latest.status, 'draft');
  assert.equal(latest.deliveries[0].status, 'draft');
  assert.equal(latest.syncStatus, 'conflict');
  assert.equal((await get(b.id)).title, 'valid edit in same batch');
  const state = await service('get_sync_status', { entityId: a.id }, actor);
  assert.equal(state.conflicts.length, 2);
  assert.ok(state.conflicts.every((c: any) => c.external_value === 'published'));
  const claims = await withDb((q) =>
    q(
      "SELECT after_value FROM change_events WHERE entity_id=$1 AND action='unverified_publication_claim'",
      [a.id],
    ),
  );
  assert.equal(claims.rows.length, 2);
  assert.ok(
    claims.rows.every(
      (c) => c.after_value.evidenceVerified === false && c.after_value.rawStatus === 'published',
    ),
  );
  const jobs = await service(
    'sync_claim',
    { provider: 'external', limit: 50, idempotencyKey: key() },
    actor,
  );
  assert.ok(!jobs.jobs.some((j: any) => j.entity_id === a.id));
  assert.ok(jobs.jobs.some((j: any) => j.entity_id === b.id));
  const publication = state.conflicts.find((c: any) => c.field === 'status');
  await assert.rejects(
    service(
      'reconcile_sync',
      {
        conflictId: publication.id,
        resolution: 'external',
        expectedVersion: latest.version,
        idempotencyKey: key(),
      },
      actor,
    ),
    { code: 'evidence_required' },
  );
  assert.equal((await service('get_sync_status', { entityId: a.id }, actor)).conflicts.length, 2);
});

test('new published records remain pending review across repeated pulls without blocking other work or duplicating claim evidence', async () => {
  const id = key();
  const deliveryId = `${id}:0`;
  const fields = {
    projectId: 'acme-studio',
    title: 'external publication',
    body: 'external original',
    status: 'published',
    deliveries: [
      { id: deliveryId, platform: 'X', status: 'published', scheduledAt: '2026-11-19T05:00:00Z' },
    ],
  };
  const first = await pull([{ externalId: id, entityId: id, expectedVersion: 0, fields }]);
  assert.equal(first.items[0].created, true);
  assert.deepEqual(
    first.items[0].conflicts.sort(),
    ['status', `delivery:${deliveryId}:status`].sort(),
  );
  let post = await get(id);
  assert.equal(post.status, 'pending_review');
  assert.equal(post.deliveries[0].status, 'pending_review');
  for (let n = 0; n < 2; n++) {
    const incoming = {
      ...canonicalPost(post),
      body: `external body ${n}`,
      status: 'published',
      [`delivery:${deliveryId}:status`]: 'published',
    };
    const result = await pull([record(post, incoming)]);
    assert.equal(result.items[0].conflicts.length, 2);
    post = await get(id);
    assert.equal(post.body, `external body ${n}`);
    assert.equal(post.status, 'pending_review');
    assert.equal(post.deliveries[0].status, 'pending_review');
  }
  const state = await service('get_sync_status', { entityId: id }, actor);
  assert.equal(state.conflicts.length, 2);
  const claims = await withDb((q) =>
    q(
      "SELECT count(*)::int n FROM change_events WHERE entity_id=$1 AND action='unverified_publication_claim'",
      [id],
    ),
  );
  assert.equal(claims.rows[0].n, 2);
  const jobs = await service(
    'sync_claim',
    { provider: 'markdown', limit: 50, idempotencyKey: key() },
    actor,
  );
  assert.ok(!jobs.jobs.some((j: any) => j.entity_id === id));
});

test('a delivery-only publication claim invalidates an already claimed push lease and can be explicitly resolved to local', async () => {
  const post = await create('active lease');
  await pull([record(post)]);
  const claim = await service(
    'sync_claim',
    { provider: 'external', limit: 50, idempotencyKey: key() },
    actor,
  );
  const job = claim.jobs.find((j: any) => j.entity_id === post.id);
  assert.ok(job);
  const statusField = `delivery:${post.deliveries[0].id}:status`;
  const result = await pull([record(post, { ...canonicalPost(post), [statusField]: 'published' })]);
  assert.deepEqual(result.items[0].conflicts, [statusField]);
  await assert.rejects(
    service(
      'sync_heartbeat',
      { id: job.id, leaseToken: job.leaseToken, idempotencyKey: key() },
      actor,
    ),
    { code: 'lease_conflict' },
  );
  await assert.rejects(
    service(
      'sync_ack',
      {
        id: job.id,
        leaseToken: job.leaseToken,
        ok: true,
        externalId: post.id,
        fieldsHash: stableHash(job.fields),
        idempotencyKey: key(),
      },
      actor,
    ),
    { code: 'lease_conflict' },
  );
  const state = await service('get_sync_status', { entityId: post.id }, actor);
  assert.equal(state.conflicts[0].external_value, 'published');
  await service(
    'reconcile_sync',
    {
      conflictId: state.conflicts[0].id,
      resolution: 'local',
      expectedVersion: post.version,
      idempotencyKey: key(),
    },
    actor,
  );
  const retried = await service(
    'sync_claim',
    { provider: 'external', limit: 50, idempotencyKey: key() },
    actor,
  );
  assert.ok(retried.jobs.some((j: any) => j.entity_id === post.id));
  assert.equal((await get(post.id)).deliveries[0].status, 'draft');
});

test('publication already backed by a verified local action remains synchronized without a false claim conflict', async () => {
  let post = await create('verified synthetic publication');
  await service(
    'record_published_action',
    {
      projectId: 'acme-studio',
      title: 'verified test action',
      channel: 'X',
      date: '2026-11-17',
      publishedUrl: 'https://example.com/synthetic-post',
      evidence: { source: 'synthetic integration fixture', verifiedAt: '2026-11-17T05:00:00Z' },
      deliveryId: post.deliveries[0].id,
      expectedDeliveryVersion: post.deliveries[0].version,
      expectedVersion: 0,
      idempotencyKey: key(),
    },
    actor,
  );
  post = await get(post.id);
  assert.equal(post.status, 'published');
  assert.equal(post.deliveries[0].status, 'published');
  const result = await pull([record(post)]);
  assert.deepEqual(result.items[0].conflicts, []);
  assert.equal((await get(post.id)).status, 'published');
});

test('seed retains scheduled state for a future multi-platform record without unverified publication claims', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'yihuimind-raw-status-seed-'));
  const id = key();
  const write = async (file: string, value: unknown) => {
    const target = path.join(root, file);
    await fs.mkdir(path.dirname(target), { recursive: true });
    await fs.writeFile(target, JSON.stringify(value));
  };
  try {
    await write('src/data/home-directory.json', { recentProjects: [] });
    await write('src/data/docs-projects.json', []);
    await write('src/data/documents.json', []);
    await write('src/data/metrics/manifest.json', {});
    await write('src/data/marketing/schedule.json', {
      records: [
        {
          recordId: id,
          title: 'legacy shared scheduled',
          status: '已发布',
          notes: '已在平台原生定时',
          scheduledIso: '2099-11-19T05:00:00Z',
          platforms: ['X', 'Threads'],
        },
      ],
    });
    await seedWorkspace(root, { documents: false, metrics: false });
    const post = await get(id);
    assert.equal(post.status, 'scheduled');
    assert.ok(post.deliveries.every((d: any) => d.status === 'scheduled'));
    assert.equal((await seedWorkspace(root, { documents: false, metrics: false })).posts, 0);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
