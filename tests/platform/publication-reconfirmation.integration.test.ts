import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '../../scripts/platform/migrate.mjs';
import { service } from '../../src/lib/platform/service';
import { toolDefinitions } from '../../src/lib/platform/mcp';
import { withDb, closeDb } from '../../src/lib/db';

const base = new URL(
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@127.0.0.1:5432/yihuimind_test',
);
if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
  throw new Error('Tests may only use disposable loopback PostgreSQL');
const name = `mind_reconfirm_${randomUUID().replaceAll('-', '')}`,
  admin = new URL(base),
  database = new URL(base);
admin.pathname = '/postgres';
database.pathname = `/${name}`;
process.env.DATABASE_URL = database.href;
const actor = { id: 'publication-reconfirmation-tests', scopes: ['read', 'marketing:write'] },
  key = () => randomUUID();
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
const reject = (request: Record<string, any>, code: string) =>
  assert.rejects(
    service('record_published_action', { ...request, idempotencyKey: key() }, actor),
    (error: any) => error.code === code,
  );
async function fixture() {
  const p = await service(
    'create_marketing_post',
    {
      projectId: 'acme-studio',
      title: 'Synthetic verified publication',
      status: 'scheduled',
      expectedVersion: 0,
      idempotencyKey: key(),
      deliveries: [{ platform: 'Instagram', scheduledAt: '2099-11-17T03:30:00Z' }],
    },
    actor,
  );
  const original = {
    id: key(),
    projectId: p.projectId,
    deliveryId: p.deliveries[0].id,
    title: p.title,
    channel: 'instagram',
    date: '2026-11-17',
    timezone: 'Asia/Shanghai',
    expectedVersion: 0,
    expectedDeliveryVersion: p.deliveries[0].version,
    publishedUrl: `https://example.test/reel/${key()}`,
    evidence: {
      source: 'synthetic live fixture',
      verifiedAt: new Date(Date.now() - 60_000).toISOString(),
    },
    idempotencyKey: key(),
  };
  const action = await service('record_published_action', original, actor);
  let post = await get(p.id);
  post = await service(
    'update_marketing_post',
    {
      id: post.id,
      expectedVersion: post.version,
      status: 'scheduled',
      deliveries: [
        {
          id: post.deliveries[0].id,
          expectedVersion: post.deliveries[0].version,
          status: 'scheduled',
        },
      ],
      idempotencyKey: key(),
    },
    actor,
  );
  const request = {
    ...original,
    expectedVersion: action.version,
    expectedDeliveryVersion: post.deliveries[0].version,
    evidence: { source: 'synthetic second live inspection', verifiedAt: new Date().toISOString() },
    idempotencyKey: key(),
  };
  return { post, original, request };
}

test('reconfirmation restores verified publication with no duplicate action and keeps original evidence in audit', async () => {
  const { post, original, request } = await fixture();
  const before = (
    await withDb((q) => q('SELECT * FROM marketing_actions WHERE id=$1', [request.id]))
  ).rows[0];
  const dry = await service('record_published_action', { ...request, preview: true }, actor);
  assert.equal(dry.preview, true);
  assert.equal((await get(post.id)).status, 'scheduled');
  assert.equal(
    (await withDb((q) => q('SELECT version FROM marketing_actions WHERE id=$1', [request.id])))
      .rows[0].version,
    1,
  );
  const first = await service('record_published_action', request, actor);
  assert.equal(first.version, 2);
  assert.deepEqual(await service('record_published_action', request, actor), first);
  const fresh = await get(post.id);
  assert.equal(fresh.status, 'published');
  assert.equal(fresh.deliveries[0].status, 'published');
  assert.equal(fresh.deliveries[0].publishedUrl, original.publishedUrl);
  assert.equal(fresh.deliveries[0].scheduledAt, post.deliveries[0].scheduledAt);
  const rows = (
    await withDb((q) =>
      q('SELECT * FROM marketing_actions WHERE delivery_id=$1', [post.deliveries[0].id]),
    )
  ).rows;
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, request.id);
  assert.equal(rows[0].version, 2);
  assert.equal(rows[0].recorded_at.toISOString(), before.recorded_at.toISOString());
  assert.deepEqual(rows[0].evidence, request.evidence);
  const events = (
    await withDb((q) =>
      q(
        "SELECT before_value,after_value FROM change_events WHERE entity_id=$1 AND action='reconfirm_published_action'",
        [request.id],
      ),
    )
  ).rows;
  assert.equal(events.length, 1);
  assert.deepEqual(events[0].before_value.evidence, original.evidence);
  assert.equal(events[0].before_value.delivery.status, 'scheduled');
  assert.equal(events[0].after_value.version, 2);
  const jobs = (
    await withDb((q) =>
      q('SELECT provider FROM sync_outbox WHERE entity_id=$1 AND entity_version=$2', [
        post.id,
        fresh.version,
      ]),
    )
  ).rows;
  assert.deepEqual(jobs.map((r) => r.provider).sort(), ['external', 'markdown']);
});

test('reconfirmation requires matching immutable action identity and current action plus delivery versions', async () => {
  const { post, request } = await fixture();
  const cases: [Record<string, any>, string][] = [
    [{ id: undefined }, 'invalid_reconfirmation'],
    [{ deliveryId: undefined }, 'invalid_reconfirmation'],
    [{ expectedVersion: 99 }, 'version_conflict'],
    [{ expectedDeliveryVersion: 99 }, 'version_conflict'],
    [{ projectId: 'other-project' }, 'publication_mismatch'],
    [{ publishedUrl: 'https://example.test/different' }, 'publication_mismatch'],
    [{ date: '2026-11-16' }, 'publication_mismatch'],
    [{ timezone: 'UTC' }, 'publication_mismatch'],
    [{ channel: 'threads' }, 'publication_mismatch'],
    [{ title: 'A different publication' }, 'publication_mismatch'],
  ];
  for (const [patch, code] of cases) await reject({ ...request, ...patch }, code);
  const other = await service(
    'create_marketing_post',
    {
      projectId: 'acme-studio',
      title: 'Different delivery',
      expectedVersion: 0,
      idempotencyKey: key(),
      deliveries: [{ platform: 'Instagram' }],
    },
    actor,
  );
  await reject(
    { ...request, deliveryId: other.deliveries[0].id, expectedDeliveryVersion: 1 },
    'publication_mismatch',
  );
  const fresh = await get(post.id);
  assert.equal(fresh.version, post.version);
  assert.equal(fresh.status, 'scheduled');
  assert.equal(fresh.deliveries[0].version, post.deliveries[0].version);
  assert.equal(
    (await withDb((q) => q('SELECT version FROM marketing_actions WHERE id=$1', [request.id])))
      .rows[0].version,
    1,
  );
});

test('new proof is mandatory and historical or missing actions cannot turn a future scheduled video into published', async () => {
  const { post, original, request } = await fixture();
  await reject({ ...request, evidence: {} }, 'evidence_required');
  await reject({ ...request, evidence: original.evidence }, 'fresh_evidence_required');
  await reject(
    {
      ...request,
      evidence: {
        source: 'synthetic stale check',
        verifiedAt: new Date(Date.now() - 25 * 60 * 60_000).toISOString(),
      },
    },
    'fresh_evidence_required',
  );
  await reject(
    {
      ...request,
      evidence: {
        source: 'synthetic future check',
        verifiedAt: new Date(Date.now() + 10 * 60_000).toISOString(),
      },
    },
    'fresh_evidence_required',
  );
  await reject({ ...request, id: key() }, 'not_found');
  await withDb((q) =>
    q('UPDATE marketing_actions SET evidence_verified=false WHERE id=$1', [request.id]),
  );
  await reject(request, 'evidence_required');
  assert.equal((await get(post.id)).status, 'scheduled');
  assert.equal(
    (
      await withDb((q) =>
        q('SELECT count(*)::int n FROM marketing_actions WHERE delivery_id=$1', [
          post.deliveries[0].id,
        ]),
      )
    ).rows[0].n,
    1,
  );
});

test('MCP schema exposes explicit create versus reconfirm versions without adding a bypass tool', () => {
  const schema = toolDefinitions.record_published_action.schema;
  const input = {
    projectId: 'acme-studio',
    title: 'Synthetic proof',
    channel: 'instagram',
    date: '2026-11-17',
    publishedUrl: 'https://example.test/reel/proof',
    evidence: { source: 'fixture', verifiedAt: new Date().toISOString() },
    idempotencyKey: key(),
  };
  assert.equal(schema.safeParse({ ...input, expectedVersion: 0 }).success, true);
  assert.equal(schema.safeParse({ ...input, expectedVersion: 1 }).success, true);
  assert.equal(schema.safeParse({ ...input, expectedVersion: -1 }).success, false);
  assert.equal(schema.safeParse(input).success, false);
  assert.equal(Object.keys(toolDefinitions).length, 18);
});
