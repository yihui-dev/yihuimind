import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { migrate } from '../../scripts/platform/migrate.mjs';
import { service, type Actor } from '../../src/lib/platform/service';
import {
  seedWorkspace,
  indexDocument,
  importLegacyAction,
  normalizeLegacyRecord,
  legacyPublishedUrl,
} from '../../src/lib/platform/seed';
import { closeDb, withDb, withTransaction } from '../../src/lib/db';
const database =
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@127.0.0.1:5432/yihuimind_test';
if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(database).hostname))
  throw new Error('Integration tests require an isolated local PostgreSQL');
process.env.DATABASE_URL = database;
const actor: Actor = {
  id: `service-test-${randomUUID()}`,
  scopes: ['read', 'projects:write', 'marketing:write', 'metrics:write', 'sync:write'],
};
const key = () => randomUUID();
const prefix = `test-${randomUUID()}`;
const posts: string[] = [];
let temp: string;
before(async () => {
  await migrate(database);
  temp = await fs.mkdtemp(path.join(os.tmpdir(), 'mind-service-'));
});
after(async () => {
  await fs.rm(temp, { recursive: true, force: true });
  await closeDb();
});
async function create(suffix: string, options: Record<string, any> = {}) {
  const id = `${prefix}-${suffix}`;
  posts.push(id);
  return service(
    'create_marketing_post',
    {
      id,
      projectId: 'acme-studio',
      title: `Test ${suffix}`,
      body: '正文测试',
      expectedVersion: 0,
      idempotencyKey: key(),
      deliveries: [
        { platform: 'X', scheduledAt: '2026-11-17T13:45:00+08:00', timezone: 'Asia/Shanghai' },
      ],
      ...options,
    },
    actor,
  );
}
const rejectsCode = (promise: Promise<any>, code: string) =>
  assert.rejects(promise, (error: any) => error.code === code);
test('full canonical import is idempotent and keeps the legacy split IDs', async () => {
  await withDb((q) =>
    q("INSERT INTO project_flags(project_id,flag) VALUES($1,'archived') ON CONFLICT DO NOTHING", [
      `${prefix}-legacy-state`,
    ]),
  );
  const legacyFlags = (
    await withDb((q) =>
      q('SELECT project_id,flag,created_at FROM project_flags ORDER BY project_id,flag'),
    )
  ).rows;
  await seedWorkspace(process.cwd());
  assert.deepEqual(
    (
      await withDb((q) =>
        q('SELECT project_id,flag,created_at FROM project_flags ORDER BY project_id,flag'),
      )
    ).rows,
    legacyFlags,
  );
  const before = await withDb(async (q) => ({
    posts: (await q('SELECT count(*) n FROM marketing_posts')).rows[0].n,
    docs: (await q('SELECT count(*) n FROM documents')).rows[0].n,
    points: (await q('SELECT count(*) n FROM metric_points')).rows[0].n,
    versions: (await q('SELECT sum(version)::text n FROM documents')).rows[0].n,
  }));
  const second = await seedWorkspace(process.cwd());
  assert.deepEqual(second, {
    projects: 0,
    documents: 0,
    posts: 0,
    deliveries: 0,
    bundles: 0,
    actions: 0,
    tasks: 0,
  });
  const after = await withDb(async (q) => ({
    posts: (await q('SELECT count(*) n FROM marketing_posts')).rows[0].n,
    docs: (await q('SELECT count(*) n FROM documents')).rows[0].n,
    points: (await q('SELECT count(*) n FROM metric_points')).rows[0].n,
    versions: (await q('SELECT sum(version)::text n FROM documents')).rows[0].n,
  }));
  assert.deepEqual(after, before);
  const seededPost = await service('get_marketing_post', { id: 'seed-post-01' }, actor);
  assert.equal(seededPost.id, 'seed-post-01');
  assert.ok(seededPost.href.startsWith('/docs/'));
  assert.ok(seededPost.markdownPath.includes('acme-studio'));
});
test('permissions, duplicate requests, mismatched idempotency and dry-run writes', async () => {
  await rejectsCode(service('list_projects', {}, { id: 'no-scope', scopes: [] }), 'forbidden');
  await rejectsCode(service('ingest_metrics', {}, { id: 'reader', scopes: ['read'] }), 'forbidden');
  const request = {
    id: `${prefix}-idempotent`,
    projectId: 'acme-studio',
    title: 'Idempotent',
    expectedVersion: 0,
    idempotencyKey: key(),
  };
  const [first, second] = await Promise.all([
    service('create_marketing_post', request, actor),
    service('create_marketing_post', request, actor),
  ]);
  assert.deepEqual(second, first);
  await rejectsCode(
    service('create_marketing_post', { ...request, title: 'different' }, actor),
    'idempotency_conflict',
  );
  const previewId = `${prefix}-preview`;
  const preview = await service(
    'create_marketing_post',
    {
      id: previewId,
      projectId: 'acme-studio',
      title: 'Preview',
      expectedVersion: 0,
      preview: true,
    },
    actor,
  );
  assert.equal(preview.preview, true);
  await rejectsCode(service('get_marketing_post', { id: previewId }, actor), 'not_found');
  const dry = await service(
    'update_marketing_post',
    { id: first.id, expectedVersion: 1, title: 'Not saved', preview: true },
    actor,
  );
  assert.equal(dry.preview, true);
  assert.equal((await service('get_marketing_post', { id: first.id }, actor)).title, 'Idempotent');
});
test('batch reschedule is atomic, preserves local time, marks native sync and supports conflict-aware undo', async () => {
  let a = await create('batch-a');
  const b = await create('batch-b');
  a = await service(
    'update_delivery',
    {
      id: a.deliveries[0].id,
      expectedVersion: 1,
      nativeScheduled: true,
      status: 'scheduled',
      idempotencyKey: key(),
    },
    actor,
  );
  const beforeA = a;
  const beforeB = b;
  const preview = await service(
    'reschedule_marketing_posts',
    {
      items: [
        { id: a.id, expectedVersion: a.version },
        { id: b.id, expectedVersion: b.version },
      ],
      shiftDays: 1,
      preview: true,
    },
    actor,
  );
  assert.equal(preview.changes.length, 2);
  assert.equal((await service('get_marketing_post', { id: a.id }, actor)).version, a.version);
  await rejectsCode(
    service(
      'reschedule_marketing_posts',
      {
        items: [
          { id: a.id, expectedVersion: a.version },
          { id: b.id, expectedVersion: 999 },
        ],
        shiftDays: 1,
        idempotencyKey: key(),
      },
      actor,
    ),
    'version_conflict',
  );
  assert.equal((await service('get_marketing_post', { id: a.id }, actor)).version, a.version);
  const move = await service(
    'reschedule_marketing_posts',
    {
      items: [
        { id: a.id, expectedVersion: a.version },
        { id: b.id, expectedVersion: b.version },
      ],
      shiftDays: 1,
      idempotencyKey: key(),
    },
    actor,
  );
  const movedA = move.items.find((x: any) => x.id === a.id);
  assert.equal(movedA.deliveries[0].scheduledAt, '2026-11-18T05:45:00.000Z');
  assert.equal(movedA.deliveries[0].platformSyncStatus, 'pending');
  const undone = await service(
    'undo_marketing_reschedule',
    { operationId: move.operationId, idempotencyKey: key() },
    actor,
  );
  assert.equal(
    undone.items.find((x: any) => x.id === a.id).deliveries[0].scheduledAt,
    beforeA.deliveries[0].scheduledAt,
  );
  assert.equal(
    undone.items.find((x: any) => x.id === b.id).deliveries[0].scheduledAt,
    beforeB.deliveries[0].scheduledAt,
  );
  const move2 = await service(
    'reschedule_marketing_posts',
    {
      items: undone.items.map((x: any) => ({ id: x.id, expectedVersion: x.version })),
      date: '2026-11-20',
      idempotencyKey: key(),
    },
    actor,
  );
  const modified = move2.items[0];
  await service(
    'update_marketing_post',
    {
      id: modified.id,
      expectedVersion: modified.version,
      title: 'Edited after move',
      idempotencyKey: key(),
    },
    actor,
  );
  await rejectsCode(
    service(
      'undo_marketing_reschedule',
      { operationId: move2.operationId, idempotencyKey: key() },
      actor,
    ),
    'version_conflict',
  );
  assert.ok(
    (await service('get_marketing_post', { id: modified.id }, actor)).title.includes('Edited'),
  );
});
test('approved text changes invalidate review; scheduled is not publication; Bio deliveries reject comment links', async () => {
  let p = await create('approval', {
    status: 'approved',
    deliveries: [{ platform: 'Instagram', scheduledAt: '2026-11-17T10:00:00+08:00' }],
  });
  assert.equal(p.deliveries[0].linkMode, 'bio');
  assert.equal(p.deliveries[0].commentContent, '');
  await rejectsCode(
    service(
      'update_delivery',
      {
        id: p.deliveries[0].id,
        expectedVersion: 1,
        commentContent: 'https://example.com',
        idempotencyKey: key(),
      },
      actor,
    ),
    'bio_required',
  );
  p = await service(
    'update_marketing_post',
    {
      id: p.id,
      expectedVersion: p.version,
      body: 'changed approved body',
      status: 'approved',
      idempotencyKey: key(),
    },
    actor,
  );
  assert.equal(p.status, 'pending_review');
  assert.equal(p.approvalInvalidated, true);
  await rejectsCode(
    service(
      'update_marketing_post',
      { id: p.id, expectedVersion: p.version, status: 'published', idempotencyKey: key() },
      actor,
    ),
    'invalid_status',
  );
  const actions = await withDb((q) =>
    q('SELECT * FROM marketing_actions WHERE delivery_id=$1', [p.deliveries[0].id]),
  );
  assert.equal(actions.rows.length, 0);
});
test('metrics preserve unknown null, timezone, archive provenance and correction history', async () => {
  const request = {
    projectId: 'acme-studio',
    source: `integration-${prefix}`,
    timezone: 'America/Los_Angeles',
    archiveRef: 'private://test/raw.json',
    points: [
      {
        metric: 'visitors',
        date: '2026-11-01',
        value: null,
        missingReason: 'upstream_unavailable',
      },
      { metric: 'revenue', date: '2026-11-01', value: 0 },
    ],
    idempotencyKey: key(),
  };
  const run = await service('ingest_metrics', request, actor);
  assert.equal((await service('ingest_metrics', request, actor)).runId, run.runId);
  const values = (
    await service('query_metrics', { projectId: 'acme-studio', source: request.source }, actor)
  ).items;
  const missing = values.find((x: any) => x.metric === 'visitors');
  assert.equal(missing.value, null);
  assert.equal(missing.missingReason, 'upstream_unavailable');
  assert.equal(missing.timezone, 'America/Los_Angeles');
  assert.equal(missing.date, '2026-11-01');
  assert.equal(missing.archiveRef, 'private://test/raw.json');
  assert.equal(values.find((x: any) => x.metric === 'revenue').value, 0);
  await rejectsCode(
    service(
      'ingest_metrics',
      {
        ...request,
        idempotencyKey: key(),
        points: [{ ...request.points[0], value: 8, expectedVersion: 99 }],
        correctionReason: 'upstream recovered',
      },
      actor,
    ),
    'version_conflict',
  );
  await service(
    'ingest_metrics',
    {
      ...request,
      idempotencyKey: key(),
      points: [{ ...request.points[0], value: 8, expectedVersion: 1 }],
      correctionReason: 'upstream recovered',
    },
    actor,
  );
  assert.equal(
    (await service('query_metrics', { source: request.source, metric: 'visitors' }, actor)).items[0]
      .version,
    2,
  );
});
test('collector bundle import and normalized ingestion appear in dashboard runtime without rebuilding', async () => {
  const projectId = `${prefix}-runtime`;
  const payload = {
    source: 'openanalytics',
    timezone: 'UTC',
    rows: [{ date: '2026-11-17', visitors: null, pageviews: 12 }],
  };
  const input = {
    projectId,
    bundleKey: 'oa-daily',
    payload,
    archiveRef: 'private://raw/canonical-oa.json',
    expectedVersion: 0,
    idempotencyKey: key(),
  };
  const imported = await service('import_metric_bundle', input, actor);
  assert.equal(imported.version, 1);
  assert.deepEqual(await service('import_metric_bundle', input, actor), imported);
  await rejectsCode(
    service('import_metric_bundle', { ...input, idempotencyKey: key() }, actor),
    'version_conflict',
  );
  await service(
    'ingest_metrics',
    {
      projectId,
      source: 'openanalytics',
      timezone: 'UTC',
      archiveRef: 'private://raw/new-day.json',
      points: [
        { metric: 'visitors', date: '2026-11-18', value: 7 },
        { metric: 'pageviews', date: '2026-11-18', value: null },
      ],
      idempotencyKey: key(),
    },
    actor,
  );
  const dashboard = await service('query_dashboard', { projectId }, actor);
  const rows = dashboard.bundles[projectId]['oa-daily'].rows;
  assert.equal(rows.find((x: any) => x.date === '2026-11-17').visitors, null);
  assert.equal(rows.find((x: any) => x.date === '2026-11-18').visitors, 7);
  assert.equal(rows.find((x: any) => x.date === '2026-11-18').pageviews, null);
  await service(
    'ingest_metrics',
    {
      projectId,
      source: 'openanalytics',
      timezone: 'Asia/Shanghai',
      archiveRef: 'private://raw/different-zone.json',
      points: [{ metric: 'visitors', date: '2026-11-18', value: 99 }],
      idempotencyKey: key(),
    },
    actor,
  );
  const zones = await service('query_dashboard', { projectId }, actor);
  assert.equal(
    zones.bundles[projectId]['oa-daily'].rows.find((x: any) => x.date === '2026-11-18').visitors,
    7,
  );
  assert.ok(zones.unmappedSeries.some((x: string) => x.includes('Asia/Shanghai')));
});
test('incremental index finds Chinese substrings and changes only modified documents', async () => {
  const sourcePath = 'content/docs/test/中文检索.md';
  await fs.mkdir(path.dirname(path.join(temp, sourcePath)), { recursive: true });
  await fs.writeFile(path.join(temp, sourcePath), '这是一个营销排期同步冲突的正文');
  const entry = {
    id: `${prefix}-doc`,
    title: '中文搜索验证',
    project: '测试',
    projectId: 'test',
    sourcePath,
    href: `/docs/test/${prefix}`,
    createdAt: '2026-11-17',
    updatedAt: '2026-11-17',
  };
  assert.equal(await withTransaction((q) => indexDocument(q, temp, entry)), true);
  assert.equal(await withTransaction((q) => indexDocument(q, temp, entry)), false);
  const found = await service('search_documents', { query: '同步冲突' }, actor);
  assert.ok(found.items.some((x: any) => x.id === entry.id));
  await fs.writeFile(path.join(temp, sourcePath), '替换正文：高频视觉供给');
  assert.equal(await withTransaction((q) => indexDocument(q, temp, entry)), true);
  const old = await service('search_documents', { q: '同步冲突' }, actor);
  assert.ok(!old.items.some((x: any) => x.id === entry.id));
  const updated = await service('search_documents', { q: '视觉供给' }, actor);
  assert.ok(updated.items.some((x: any) => x.id === entry.id));
});
test('trash is item-scoped, versioned across restoration, concurrent-safe and idempotent', async () => {
  const request = {
    action: 'delete',
    kind: 'document',
    projectId: 'acme-studio',
    projectTitle: 'Acme Studio',
    title: 'Trash test',
    folderPath: ['missing-parent'],
    url: `/docs/acme-studio/${prefix}-trash`,
    expectedVersion: 0,
    idempotencyKey: key(),
  };
  const first = await service('trash', request, actor);
  assert.equal(first.version, 1);
  assert.deepEqual(await service('trash', request, actor), first);
  const item = first.record.items.find((x: any) => x.url === request.url);
  assert.equal(item.version, 1);
  const restored = await service(
    'trash',
    { action: 'restore', id: item.id, expectedVersion: 1, idempotencyKey: key() },
    actor,
  );
  assert.equal(restored.version, 2);
  assert.ok(!restored.record.items.some((x: any) => x.id === item.id));
  assert.ok(restored.record.relocations.some((x: any) => x.key === request.url));
  const state = await service('get_trash', {}, actor);
  assert.equal(state.versions[item.id], 2);
  await rejectsCode(
    service('trash', { ...request, idempotencyKey: key() }, actor),
    'version_conflict',
  );
  await service('trash', { ...request, expectedVersion: 2, idempotencyKey: key() }, actor);
  const outcomes = await Promise.allSettled(
    ['restore', 'purge'].map((action) =>
      service('trash', { action, id: item.id, expectedVersion: 3, idempotencyKey: key() }, actor),
    ),
  );
  assert.equal(outcomes.filter((x) => x.status === 'fulfilled').length, 1);
  assert.equal(outcomes.filter((x) => x.status === 'rejected').length, 1);
});

test('legacy imports retain missing URLs, scheduled actions, original source and unknown timestamps', async () => {
  const projectId = `${prefix}-legacy-actions`;
  const noUrl = {
    id: 'without-url',
    date: '2026-11-17',
    channel: 'threads',
    title: 'Legacy without link',
    url: null,
    status: 'published',
    source: 'original action log',
    note: 'Do not invent a link',
    recordedAt: null,
  };
  const scheduled = {
    ...noUrl,
    id: 'scheduled',
    title: 'Scheduled action',
    status: 'scheduled',
    url: 'http://legacy.example/old-entry',
    source: { kind: 'old-source', note: 'retained' },
  };
  await withTransaction(async (q) => {
    assert.equal(
      await importLegacyAction(q, projectId, noUrl, 'src/data/marketing-actions/fixture.json'),
      1,
    );
    assert.equal(
      await importLegacyAction(q, projectId, scheduled, 'src/data/marketing-actions/fixture.json'),
      1,
    );
    assert.equal(
      await importLegacyAction(q, projectId, noUrl, 'src/data/marketing-actions/fixture.json'),
      0,
    );
  });
  const rows = await withDb((q) =>
    q('SELECT * FROM marketing_actions WHERE project_id=$1 ORDER BY id', [projectId]),
  );
  assert.equal(rows.rows.length, 2);
  const missing = rows.rows.find((x) => x.id.endsWith('without-url'));
  assert.ok(missing);
  assert.equal(missing.published_url, null);
  assert.equal(missing.recorded_at, null);
  assert.equal(missing.evidence_verified, false);
  assert.equal(missing.evidence.verification, 'legacy_unverified');
  assert.equal(missing.evidence.verifiedAt, null);
  assert.equal(missing.evidence.source, 'original action log');
  assert.equal(missing.metadata.note, 'Do not invent a link');
  const data = await service('query_dashboard', { projectId }, actor);
  assert.equal(
    data.actions[projectId].find((x: any) => x.id.endsWith('scheduled')).status,
    'scheduled',
  );
  assert.equal(data.actions[projectId].find((x: any) => x.id.endsWith('without-url')).url, null);
  const publication = await service(
    'record_published_action',
    {
      projectId,
      id: `${prefix}-verified-action`,
      title: 'New verified action',
      date: '2026-11-17',
      channel: 'x',
      publishedUrl: 'https://x.com/test/status/123456789',
      evidence: {
        source: 'operator inspected publication',
        verifiedAt: '2026-11-17T10:00:00+08:00',
      },
      expectedVersion: 0,
      idempotencyKey: key(),
    },
    actor,
  );
  const verified = (
    await withDb((q) =>
      q('SELECT status,evidence_verified FROM marketing_actions WHERE id=$1', [publication.id]),
    )
  ).rows[0];
  assert.equal(verified.status, 'published');
  assert.equal(verified.evidence_verified, true);
});
test('legacy published labels with native/future schedules are classified by per-platform publication evidence', () => {
  const now = Date.parse('2026-11-17T00:00:00Z');
  const native = {
    status: '已发布',
    notes: '已定时，将于 2026-11-16 08:02 发布',
    scheduledIso: '2026-11-16T08:02:00+08:00',
    publishedUrl: '',
  };
  assert.equal(normalizeLegacyRecord(native, now).status, 'scheduled');
  const future = {
    status: 'published',
    notes: '',
    scheduledAt: Date.parse('2031-01-01T10:00:00Z'),
    publishedUrl: '',
  };
  assert.equal(normalizeLegacyRecord(future, now).status, 'scheduled');
  assert.equal(
    normalizeLegacyRecord({ ...native, publishedUrl: 'https://acme.example.com/' }, now).status,
    'scheduled',
  );
  const linked = {
    ...native,
    publishedUrl: '[https://x.com/test/status/123456789](https://x.com/test/status/123456789)',
  };
  assert.equal(normalizeLegacyRecord(linked, now, 'X (Twitter)').status, 'published');
  assert.equal(
    legacyPublishedUrl(linked.publishedUrl, 'X (Twitter)'),
    'https://x.com/test/status/123456789',
  );
  const mixed = {
    ...native,
    publishedUrl: '[https://youtu.be/example12](https://youtu.be/example12)',
  };
  assert.equal(normalizeLegacyRecord(mixed, now, 'YouTube Shorts').status, 'published');
  assert.equal(normalizeLegacyRecord(mixed, now, 'Instagram').status, 'scheduled');
  assert.equal(normalizeLegacyRecord(mixed, now, 'TikTok').status, 'scheduled');
  assert.equal(
    normalizeLegacyRecord({ ...mixed, platforms: ['YouTube Shorts', 'Instagram', 'TikTok'] }, now)
      .status,
    'scheduled',
  );
});
