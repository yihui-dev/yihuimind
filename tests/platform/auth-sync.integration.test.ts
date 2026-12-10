import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import pg from 'pg';
import { migrate } from '../../scripts/platform/migrate.mjs';
import { withDb, closeDb } from '../../src/lib/db';
import { service, stableHash } from '../../src/lib/platform/service';
import { canonicalPost, completeSnapshot, threeWayMerge } from '../../src/lib/platform/sync';
import {
  authenticate,
  authenticateToken,
  tokenDigest,
  checkBrowserOrigin,
} from '../../src/lib/platform/auth';
import {
  MarkdownAdapter,
  markdownFields,
  updateMarkdown,
  safeMarkdownPath,
} from '../../scripts/platform/adapters';
import { POST as mcpPost } from '../../src/app/mcp/route';
import { POST as invokePost } from '../../src/app/api/platform/invoke/route';
const base = new URL(
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@127.0.0.1:5432/yihuimind_test',
);
if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
  throw new Error('Tests may only use a temporary loopback PostgreSQL');
const dbName = `mind_sync_${randomUUID().replaceAll('-', '')}`;
const adminUrl = new URL(base);
adminUrl.pathname = '/postgres';
const url = new URL(base);
url.pathname = `/${dbName}`;
process.env.DATABASE_URL = url.href;
const actor = {
  id: 'sync-tests',
  scopes: ['read', 'projects:write', 'marketing:write', 'metrics:write', 'sync:write'],
};
const key = () => randomUUID();
let temp = '';
const token = 'test-only-service-token-with-sufficient-length';
before(async () => {
  const client = new pg.Client({ connectionString: adminUrl.href });
  await client.connect();
  await client.query(`CREATE DATABASE ${dbName}`);
  await client.end();
  await migrate(url.href);
  temp = await fs.mkdtemp(path.join(os.tmpdir(), 'mind-adapter-test-'));
  await fs.mkdir(path.join(temp, 'content/docs'), { recursive: true });
  process.env.YIHUIMIND_SERVICE_TOKENS = JSON.stringify([
    { id: 'owner', sha256: tokenDigest(token), scopes: actor.scopes },
    { id: 'reader', sha256: tokenDigest('reader-test-token'), scopes: ['read'] },
  ]);
});
after(async () => {
  await closeDb();
  await fs.rm(temp, { recursive: true, force: true });
  const client = new pg.Client({ connectionString: adminUrl.href });
  await client.connect();
  await client.query(`DROP DATABASE ${dbName}`);
  await client.end();
});
async function create(title: string) {
  return service(
    'create_marketing_post',
    {
      projectId: 'acme-studio',
      title,
      body: '基线正文',
      expectedVersion: 0,
      idempotencyKey: key(),
      deliveries: [{ platform: 'X', scheduledAt: '2026-11-17T05:00:00Z' }],
    },
    actor,
  );
}
async function baseline(post: any, provider = 'external') {
  return service(
    'sync_pull',
    {
      provider,
      records: [
        {
          externalId: post.id,
          entityId: post.id,
          expectedVersion: post.version,
          fields: canonicalPost(post),
        },
      ],
      idempotencyKey: key(),
    },
    actor,
  );
}
async function rpc(method: string, params: Record<string, unknown> = {}, bearer = token) {
  const response = await mcpPost(
    new Request('http://localhost/mcp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream',
        Authorization: `Bearer ${bearer}`,
      },
      body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
    }),
  );
  return { status: response.status, body: await response.json() };
}
test('authentication requires independent tokens and scoped credentials; cookie and same-origin cannot authorize MCP', async () => {
  assert.equal(authenticateToken(token).id, 'owner');
  assert.throws(() => authenticateToken('wrong'), { status: 401 });
  await assert.rejects(
    authenticate(
      new Request('http://localhost/mcp', {
        headers: { cookie: `ym_session=${token}`, origin: 'http://localhost' },
      }),
      { machineOnly: true },
    ),
    { status: 401 },
  );
  const cookieRequest = new Request('http://localhost/api/platform/invoke', {
    method: 'POST',
    headers: {
      cookie: `ym_session=${token}`,
      'Content-Type': 'application/json',
      origin: 'http://localhost',
    },
    body: JSON.stringify({ action: 'list_projects' }),
  });
  assert.equal((await invokePost(cookieRequest)).status, 401);
  assert.throws(
    () =>
      checkBrowserOrigin(
        new Request('http://localhost/api/anything', {
          method: 'POST',
          headers: { origin: 'https://evil.example' },
        }),
      ),
    { status: 403 },
  );
  const rejected = await mcpPost(
    new Request('http://localhost/mcp', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', origin: 'http://localhost' },
      body: '{}',
    }),
  );
  assert.equal(rejected.status, 401);
});
test('official Streamable HTTP handshake, scoped discovery, real write/read and replay work against PostgreSQL', async () => {
  const init = await rpc('initialize', {
    protocolVersion: '2025-03-26',
    capabilities: {},
    clientInfo: { name: 'integration-client', version: '1' },
  });
  assert.equal(init.status, 200);
  assert.equal(init.body.result.serverInfo.name, 'yihuimind');
  const tools = await rpc('tools/list');
  assert.equal(tools.body.result.tools.length, 18);
  const reader = await rpc('tools/list', {}, 'reader-test-token');
  assert.ok(
    reader.body.result.tools.every(
      (tool: any) =>
        !['update_project', 'create_marketing_post', 'reschedule_marketing_posts'].includes(
          tool.name,
        ),
    ),
  );
  const args = {
    projectId: 'acme-studio',
    title: 'MCP真实创建',
    expectedVersion: 0,
    idempotencyKey: key(),
    deliveries: [{ platform: 'X', scheduledAt: '2026-11-17T05:00:00Z' }],
  };
  const created = await rpc('tools/call', { name: 'create_marketing_post', arguments: args });
  assert.ok(!created.body.result.isError, JSON.stringify(created.body));
  const post = created.body.result.structuredContent;
  assert.equal(post.title, args.title);
  const duplicate = await rpc('tools/call', { name: 'create_marketing_post', arguments: args });
  assert.equal(duplicate.body.result.structuredContent.id, post.id);
  const move = await rpc('tools/call', {
    name: 'reschedule_marketing_posts',
    arguments: {
      items: [{ id: post.id, expectedVersion: post.version }],
      shiftDays: 1,
      idempotencyKey: key(),
    },
  });
  assert.ok(!move.body.result.isError, JSON.stringify(move.body));
  const operationId = move.body.result.structuredContent.operationId;
  const undo = await rpc('tools/call', {
    name: 'reschedule_marketing_posts',
    arguments: { operation: 'undo', operationId, idempotencyKey: key() },
  });
  assert.ok(!undo.body.result.isError, JSON.stringify(undo.body));
  const denied = await rpc(
    'tools/call',
    {
      name: 'update_marketing_post',
      arguments: { id: post.id, title: 'unauthorized', expectedVersion: 1, idempotencyKey: key() },
    },
    'reader-test-token',
  );
  assert.ok(denied.body.error || denied.body.result?.isError);
  assert.equal((await service('get_marketing_post', { id: post.id }, actor)).title, args.title);
});
test('three-way merge combines separate fields and surfaces same-field conflicts without silent overwrite', async () => {
  const post = await create('同步基线');
  await baseline(post);
  const local = await service(
    'update_marketing_post',
    { id: post.id, expectedVersion: post.version, title: '本地标题', idempotencyKey: key() },
    actor,
  );
  const external = { ...canonicalPost(post), body: '外部同步修改正文' };
  const result = await service(
    'sync_pull',
    {
      provider: 'external',
      records: [{ externalId: post.id, expectedVersion: local.version, fields: external }],
      idempotencyKey: key(),
    },
    actor,
  );
  assert.deepEqual(result.items[0].conflicts, []);
  let latest = await service('get_marketing_post', { id: post.id }, actor);
  assert.equal(latest.title, '本地标题');
  assert.equal(latest.body, '外部同步修改正文');
  latest = await service(
    'update_marketing_post',
    { id: post.id, expectedVersion: latest.version, body: '本机再次修改', idempotencyKey: key() },
    actor,
  );
  const conflictRequest = {
    provider: 'external',
    records: [
      {
        externalId: post.id,
        expectedVersion: latest.version,
        fields: { body: '外部同步并发修改' },
      },
    ],
    idempotencyKey: key(),
  };
  const conflict = await service('sync_pull', conflictRequest, actor);
  assert.deepEqual(conflict.items[0].conflicts, ['body']);
  assert.deepEqual(await service('sync_pull', conflictRequest, actor), conflict);
  const current = await service('get_marketing_post', { id: post.id }, actor);
  assert.equal(current.body, '本机再次修改');
  assert.equal(current.syncStatus, 'conflict');
  const { jobs } = await service(
    'sync_claim',
    { provider: 'markdown', idempotencyKey: key() },
    actor,
  );
  assert.ok(!jobs.some((job: any) => job.entity_id === post.id));
  const state = await service('get_sync_status', { entityId: post.id }, actor);
  const item = state.conflicts.find((c: any) => c.field === 'body');
  await assert.rejects(
    service(
      'reconcile_sync',
      { conflictId: item.id, resolution: 'external', expectedVersion: 999, idempotencyKey: key() },
      actor,
    ),
    { code: 'version_conflict' },
  );
  const resolved = await service(
    'reconcile_sync',
    {
      conflictId: item.id,
      resolution: 'external',
      expectedVersion: current.version,
      idempotencyKey: key(),
    },
    actor,
  );
  assert.ok(resolved.version > current.version);
  assert.equal(
    (await service('get_marketing_post', { id: post.id }, actor)).body,
    '外部同步并发修改',
  );
});
test('incomplete pages cannot delete; complete terminal pagination writes recoverable tombstones', async () => {
  const a = await create('完整分页A'),
    b = await create('完整分页B');
  await baseline(a);
  await baseline(b);
  const record = { externalId: a.id, expectedVersion: a.version, fields: canonicalPost(a) };
  const partial = await service(
    'sync_pull',
    {
      provider: 'external',
      pages: [
        { ok: true, pageToken: null, nextPageToken: 'next', hasMore: true, records: [record] },
      ],
      allowDeletions: true,
      idempotencyKey: key(),
    },
    actor,
  );
  assert.equal(partial.deletionsProtected, true);
  assert.equal((await service('get_marketing_post', { id: b.id }, actor)).deletedAt, null);
  assert.equal(
    completeSnapshot([
      { ok: true, pageToken: null, nextPageToken: '2', hasMore: true, records: [] },
      { ok: false, pageToken: '2', hasMore: false, records: [] },
    ]),
    false,
  );
  const complete = await service(
    'sync_pull',
    {
      provider: 'external',
      pages: [
        { ok: true, pageToken: null, nextPageToken: null, hasMore: false, records: [record] },
      ],
      allowDeletions: true,
      idempotencyKey: key(),
    },
    actor,
  );
  assert.equal(complete.complete, true);
  assert.ok(complete.tombstones >= 1);
  assert.ok((await service('get_marketing_post', { id: b.id }, actor)).deletedAt);
  const mapping = await withDb((q) =>
    q('SELECT * FROM external_mappings WHERE entity_id=$1', [b.id]),
  );
  assert.ok(mapping.rows[0].deleted_at);
});
test('outbox leases enforce ownership, ack payload identity, replay and failed-job retries', async () => {
  const post = await create('队列幂等');
  await baseline(post, 'markdown');
  const claimed = await service(
    'sync_claim',
    { provider: 'markdown', limit: 50, idempotencyKey: key() },
    actor,
  );
  const job = claimed.jobs.find((x: any) => x.entity_id === post.id);
  assert.ok(job);
  await assert.rejects(
    service('sync_ack', { id: job.id, leaseToken: key(), ok: true, idempotencyKey: key() }, actor),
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
        fieldsHash: 'wrong',
        idempotencyKey: key(),
      },
      actor,
    ),
    { code: 'payload_mismatch' },
  );
  const ack = {
    id: job.id,
    leaseToken: job.leaseToken,
    ok: true,
    externalId: post.id,
    fieldsHash: stableHash(job.fields),
    idempotencyKey: key(),
  };
  const receipt = await service('sync_ack', ack, actor);
  assert.equal(receipt.status, 'succeeded');
  assert.deepEqual(await service('sync_ack', ack, actor), receipt);
  const fresh = await service(
    'update_marketing_post',
    { id: post.id, expectedVersion: post.version, title: '队列重试', idempotencyKey: key() },
    actor,
  );
  const next = (
    await service('sync_claim', { provider: 'markdown', limit: 50, idempotencyKey: key() }, actor)
  ).jobs.find((x: any) => x.entity_id === post.id);
  assert.equal(next.entity_version, fresh.version);
  await service(
    'sync_ack',
    {
      id: next.id,
      leaseToken: next.leaseToken,
      ok: false,
      error: 'offline',
      idempotencyKey: key(),
    },
    actor,
  );
  assert.ok(
    (await service('get_sync_status', { entityId: post.id }, actor)).outbox.some(
      (x: any) => x.status === 'failed',
    ),
  );
  await service('reconcile_sync', { retry: true, idempotencyKey: key() }, actor);
  assert.ok(
    (await service('get_sync_status', { entityId: post.id }, actor)).outbox.some(
      (x: any) => x.status === 'pending',
    ),
  );
});
test('Markdown round trip preserves manual notes, stable paths, Chinese text and refuses escaping symlinks', async () => {
  const post = await create('原文标题');
  post.markdownPath = 'content/docs/acme-studio/posts/stable-id.md';
  const old =
    '---\ntitle: "原文标题"\ncustom: "手工字段"\n---\n\n手工导语\n\n## 一楼正文\n\n```text\n基线正文\n```\n\n保留这一句手工备注\n\n## 二楼评论\n\n```text\n评论\n```\n\n## 手工复盘\n\n保留我的复盘\n';
  const output = updateMarkdown(old, { ...post, body: '新正文中文同步' });
  assert.ok(output.includes('custom: "手工字段"'));
  assert.ok(output.includes('保留我的复盘'));
  assert.ok(output.includes('保留这一句手工备注'));
  assert.equal(markdownFields(output, post).body, '新正文中文同步');
  const target = await safeMarkdownPath(temp, post.markdownPath, true);
  await fs.writeFile(target, output);
  const adapter = new MarkdownAdapter(temp);
  const record = await adapter.read(post);
  assert.equal(record?.externalPath, post.markdownPath);
  assert.equal(record?.fields.body, '新正文中文同步');
  await assert.rejects(
    safeMarkdownPath(temp, 'content/docs/../../../etc/passwd.md'),
    /Only mapped/,
  );
  await fs.symlink(os.tmpdir(), path.join(temp, 'content/docs/escape'));
  await assert.rejects(safeMarkdownPath(temp, 'content/docs/escape/evil.md', true), /escapes/);
});
test('merge semantics retain null as an explicit change and preserve missing external fields', () => {
  const result = threeWayMerge({ a: 1, b: 2 }, { a: 1, b: 3 }, { a: null });
  assert.deepEqual(result.merged, { a: null, b: 3 });
  assert.deepEqual(result.conflicts, []);
});
test('runtime DML role can use the service while PostgreSQL rejects schema changes', async () => {
  const role = `mind_runtime_${randomUUID().replaceAll('-', '')}`;
  const rolePassword = `pw_${randomUUID().replaceAll('-', '')}`;
  const admin = new pg.Client({ connectionString: url.href });
  await admin.connect();
  try {
    await admin.query(`CREATE ROLE ${role} LOGIN PASSWORD '${rolePassword}'`);
    await admin.query(`GRANT USAGE ON SCHEMA public TO ${role}`);
    await admin.query(
      `GRANT SELECT,INSERT,UPDATE,DELETE ON ALL TABLES IN SCHEMA public TO ${role}`,
    );
    await admin.query(`GRANT USAGE,SELECT ON ALL SEQUENCES IN SCHEMA public TO ${role}`);
    const runtime = new URL(url);
    runtime.username = role;
    runtime.password = rolePassword;
    const client = new pg.Client({ connectionString: runtime.href });
    await client.connect();
    try {
      await assert.rejects(
        client.query('CREATE TABLE forbidden_runtime_ddl(id integer)'),
        (error: any) => error.code === '42501',
      );
      await client.query('SELECT count(*) FROM marketing_posts');
      await client.query('BEGIN');
      await client.query(
        "INSERT INTO projects(id,title,href) VALUES('runtime-permission-test','Runtime','/docs/runtime')",
      );
      await client.query('ROLLBACK');
    } finally {
      await client.end();
    }
    const { spawnSync } = await import('node:child_process');
    const code =
      "import {service} from './src/lib/platform/service.ts';import {closeDb} from './src/lib/db.ts';const a={id:'runtime-dml',scopes:['read','marketing:write']};await service('list_projects',{},a);await service('create_marketing_post',{id:'runtime-dml-real-service',projectId:'acme-studio',title:'DML role integration',expectedVersion:0,idempotencyKey:'runtime-dml-1'},a);await closeDb();";
    const child = spawnSync(
      process.execPath,
      ['--import', 'tsx', '--input-type=module', '-e', code],
      { env: { ...process.env, DATABASE_URL: runtime.href }, encoding: 'utf8', timeout: 30000 },
    );
    assert.equal(child.status, 0, child.stderr);
  } finally {
    await admin.query(`DROP OWNED BY ${role}`).catch(() => {});
    await admin.query(`DROP ROLE IF EXISTS ${role}`);
    await admin.end();
  }
});
test('external approved-body edits cannot restore prior delivery approval during synchronization', async () => {
  let post = await service(
    'create_marketing_post',
    {
      projectId: 'acme-studio',
      title: '审核同步测试',
      body: '旧正文',
      status: 'approved',
      expectedVersion: 0,
      idempotencyKey: key(),
      deliveries: [
        { platform: 'X', scheduledAt: '2026-11-17T05:00:00Z' },
        { platform: 'Instagram', scheduledAt: '2026-11-17T06:00:00Z' },
      ],
    },
    actor,
  );
  await baseline(post);
  const external = { ...canonicalPost(post), body: '外部修改了正文' };
  await service(
    'sync_pull',
    {
      provider: 'external',
      records: [{ externalId: post.id, expectedVersion: post.version, fields: external }],
      idempotencyKey: key(),
    },
    actor,
  );
  post = await service('get_marketing_post', { id: post.id }, actor);
  assert.equal(post.status, 'pending_review');
  assert.ok(post.deliveries.every((d: any) => d.status === 'pending_review'));
});
test('newer sync versions wait for the active entity lease and only its owner can renew', async () => {
  const post = await create('版本串行同步');
  const claimed = await service(
    'sync_claim',
    { provider: 'markdown', limit: 50, idempotencyKey: key() },
    actor,
  );
  const oldJob = claimed.jobs.find((j: any) => j.entity_id === post.id);
  assert.ok(oldJob);
  await service(
    'update_marketing_post',
    { id: post.id, expectedVersion: post.version, title: '队列的新版本', idempotencyKey: key() },
    actor,
  );
  assert.ok(
    !(
      await service('sync_claim', { provider: 'markdown', limit: 50, idempotencyKey: key() }, actor)
    ).jobs.some((j: any) => j.entity_id === post.id),
  );
  await assert.rejects(
    service('sync_heartbeat', { id: oldJob.id, leaseToken: key(), idempotencyKey: key() }, actor),
    { code: 'lease_conflict' },
  );
  assert.equal(
    (
      await service(
        'sync_heartbeat',
        { id: oldJob.id, leaseToken: oldJob.leaseToken, idempotencyKey: key() },
        actor,
      )
    ).renewed,
    true,
  );
  await service(
    'sync_ack',
    {
      id: oldJob.id,
      leaseToken: oldJob.leaseToken,
      ok: true,
      externalId: post.id,
      fieldsHash: stableHash(oldJob.fields),
      idempotencyKey: key(),
    },
    actor,
  );
  assert.ok(
    (
      await service('sync_claim', { provider: 'markdown', limit: 50, idempotencyKey: key() }, actor)
    ).jobs.some((j: any) => j.entity_id === post.id && j.entity_version === 2),
  );
});
