import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { NextRequest } from 'next/server';
import { migrate } from '../../scripts/platform/migrate.mjs';
import { service, stableHash } from '../../src/lib/platform/service';
import { withDb, closeDb } from '../../src/lib/db';
import { tokenDigest } from '../../src/lib/platform/auth';
import { proxy } from '../../src/proxy';
import { GET as download } from '../../src/app/api/files/[id]/route';
import { GET as raw } from '../../src/app/api/files/[id]/raw/route';
import { GET as asset } from '../../src/app/api/files/[id]/[...asset]/route';

const base = new URL(process.env.TEST_DATABASE_URL!);
if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
  throw new Error('Tests require disposable loopback PostgreSQL');
const name = `mind_security_${randomUUID().replaceAll('-', '')}`;
const adminUrl = new URL(base);
adminUrl.pathname = '/postgres';
const url = new URL(base);
url.pathname = `/${name}`;
process.env.DATABASE_URL = url.href;
const actor = { id: 'collector-race', scopes: ['read', 'metrics:write'] };
const key = () => randomUUID();
before(async () => {
  const admin = new pg.Client({ connectionString: adminUrl.href });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  await migrate(url.href);
  process.env.YIHUIMIND_SERVICE_TOKENS = JSON.stringify([
    { id: 'writer', sha256: tokenDigest('writer-only'), scopes: ['metrics:write'] },
    { id: 'reader', sha256: tokenDigest('reader-only'), scopes: ['read'] },
  ]);
});
after(async () => {
  await closeDb();
  const admin = new pg.Client({ connectionString: adminUrl.href });
  await admin.connect();
  await admin.query(`DROP DATABASE ${name}`);
  await admin.end();
});

test('write-only credentials cannot render pages, download documents, read raw content or assets', async () => {
  for (const path of [
    '/docs/acme-studio',
    '/api/files/example',
    '/api/files/example/raw',
    '/api/files/example/image.png',
  ]) {
    const response = await proxy(
      new NextRequest(`https://mind.example${path}`, {
        headers: { authorization: 'Bearer writer-only' },
      }),
    );
    assert.equal(response.status, 403, path);
  }
  const headers = { authorization: 'Bearer writer-only' };
  assert.equal(
    (
      await download(new Request('https://mind.example/api/files/example', { headers }), {
        params: Promise.resolve({ id: 'example' }),
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await raw(new Request('https://mind.example/api/files/example/raw', { headers }), {
        params: Promise.resolve({ id: 'example' }),
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await asset(new Request('https://mind.example/api/files/example/image.png', { headers }), {
        params: Promise.resolve({ id: 'example', asset: ['image.png'] }),
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await proxy(
        new NextRequest('https://mind.example/docs/acme-studio', {
          headers: { authorization: 'Bearer reader-only' },
        }),
      )
    ).headers.get('x-middleware-next'),
    '1',
  );
  assert.equal(
    (await proxy(new NextRequest('https://mind.example/api/health'))).headers.get(
      'x-middleware-next',
    ),
    '1',
  );
});

test('concurrent first metric inserts accept one value and reject stale writers without false audit history', async () => {
  const shared = {
    projectId: 'acme-studio',
    source: 'race-source',
    timezone: 'Asia/Shanghai',
    archiveRef: 'test://race-fixture',
  };
  await service(
    'ingest_metrics',
    {
      ...shared,
      idempotencyKey: key(),
      points: [{ metric: 'visits', date: '2026-11-18', value: 1, expectedVersion: 0 }],
    },
    actor,
  );
  // Make simultaneous first inserts overlap, including on fast local PostgreSQL.
  await withDb(async (q) => {
    await q(
      "CREATE FUNCTION delay_test_metric_insert() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.date='2026-11-19' THEN PERFORM pg_sleep(0.08); END IF; RETURN NEW; END $$",
    );
    await q(
      'CREATE TRIGGER delay_test_metric_insert BEFORE INSERT ON metric_points FOR EACH ROW EXECUTE FUNCTION delay_test_metric_insert()',
    );
  });
  const results = await Promise.allSettled(
    Array.from({ length: 6 }, (_, i) =>
      service(
        'ingest_metrics',
        {
          ...shared,
          idempotencyKey: key(),
          points: [{ metric: 'visits', date: '2026-11-19', value: 10 + i, expectedVersion: 0 }],
        },
        actor,
      ),
    ),
  );
  assert.equal(results.filter((r) => r.status === 'fulfilled').length, 1);
  for (const result of results)
    if (result.status === 'rejected') assert.equal(result.reason.code, 'version_conflict');
  const series = stableHash({
    projectId: 'acme-studio',
    source: 'race-source',
    metric: 'visits',
    timezone: 'Asia/Shanghai',
  });
  await withDb(async (q) => {
    const point = (
      await q("SELECT value,version FROM metric_points WHERE series_id=$1 AND date='2026-11-19'", [
        series,
      ])
    ).rows[0];
    assert.equal(point.version, 1);
    assert.ok(point.value >= 10 && point.value <= 15);
    const audit = (
      await q('SELECT before_value,after_value FROM change_events WHERE entity_id=$1', [
        `${series}:2026-11-19`,
      ])
    ).rows;
    assert.equal(audit.length, 1);
    assert.equal(audit[0].before_value, null);
    assert.equal(
      (await q("SELECT count(*)::int n FROM ingestion_runs WHERE source='race-source'")).rows[0].n,
      2,
    );
  });
});
