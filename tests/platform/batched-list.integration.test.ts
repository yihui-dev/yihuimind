import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '../../scripts/platform/migrate.mjs';
import { invalidateHomeCache, service } from '../../src/lib/platform/service';
import { withDb, getPool, closeDb } from '../../src/lib/db';

const base = new URL(
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@127.0.0.1:5432/yihuimind_test',
);
if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
  throw new Error('Batch list tests require a disposable loopback PostgreSQL');
const dbName = `mind_batch_${randomUUID().replaceAll('-', '')}`;
const adminUrl = new URL(base);
adminUrl.pathname = '/postgres';
const url = new URL(base);
url.pathname = `/${dbName}`;
process.env.DATABASE_URL = url.href;
const actor = { id: 'batch-list-tests', scopes: ['read', 'sync:write'] };
const projectId = 'list-project';
const postIds = Array.from({ length: 8 }, (_, i) => `post-${i}`);
async function admin(sql: string) {
  const client = new pg.Client({ connectionString: adminUrl.href });
  await client.connect();
  try {
    await client.query(sql);
  } finally {
    await client.end();
  }
}
before(async () => {
  await admin(`CREATE DATABASE ${dbName}`);
  await migrate(url.href);
  await withDb(async (q) => {
    for (let i = 0; i < 3; i++)
      await q(
        'INSERT INTO projects(id,title,href,metadata,version,updated_at) VALUES($1,$2,$3,$4::jsonb,$5,$6)',
        [
          `project-${i}`,
          `Project ${i}`,
          `/docs/project-${i}`,
          JSON.stringify({ accent: 'blue', homeVisible: true }),
          i + 1,
          `2026-01-0${i + 1}T00:00:00Z`,
        ],
      );
    await q(
      "INSERT INTO project_flags(project_id,flag) VALUES('project-0','archived'),('project-1','deleted'),('project-2','archived')",
    );
    await q(
      "INSERT INTO documents(id,project_id,title,href,source_path,updated_at) VALUES('recent-doc','project-0','Recent','/docs/project-0/recent','content/docs/project-0/recent.md','2026-02-01T00:00:00Z')",
    );
    for (let i = 0; i < postIds.length; i++) {
      const postId = postIds[i];
      await q(
        'INSERT INTO marketing_posts(id,project_id,title,body,comment_content,language,asset_urls,metadata,markdown_path,legacy_href,version,created_at,updated_at,deleted_at) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb,$9,$10,$11,$12,$12,$13)',
        [
          postId,
          projectId,
          `Title ${i}`,
          `正文 ${i}`,
          `Comment ${i}`,
          'en',
          JSON.stringify(['https://example.com/asset.webp']),
          JSON.stringify({ rawRecord: { source: i } }),
          `content/docs/list-project/posts/${postId}.md`,
          i === 0 ? '/docs/list-project/original' : null,
          i + 2,
          `2026-01-0${i + 1}T00:00:00Z`,
          i === 7 ? '2026-01-09T00:00:00Z' : null,
        ],
      );
      // Reversed insertion order catches accidental grouping or delivery-order changes.
      if (i !== 6)
        for (const [suffix, platform] of [
          ['b', 'X'],
          ['a', 'Instagram'],
        ])
          await q(
            'INSERT INTO marketing_deliveries(id,post_id,platform,account,language,scheduled_at,timezone,status,version,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb)',
            [
              `${postId}:${suffix}`,
              postId,
              platform,
              `${platform}-${i}`,
              'en',
              `2026-01-0${i + 1}T12:00:00Z`,
              'UTC',
              i === 0 ? 'scheduled' : 'draft',
              i + 3,
              JSON.stringify({ deliverySource: suffix }),
            ],
          );
      for (const provider of ['external', 'markdown']) {
        const state =
          i === 1 && provider === 'external'
            ? 'failed'
            : i === 2 && provider === 'markdown'
              ? 'conflict'
              : i === 4
                ? 'pending'
                : i === 5
                  ? 'processing'
                  : 'succeeded';
        await q(
          "INSERT INTO sync_outbox(id,entity_type,entity_id,entity_version,provider,payload,status) VALUES($1,'marketing_post',$2,$3,$4,'{}',$5)",
          [randomUUID(), postId, i + 2, provider, state],
        );
        await q(
          "INSERT INTO external_mappings(provider,entity_type,entity_id,external_id,external_path) VALUES($1,'marketing_post',$2,$3,$4)",
          [
            provider,
            postId,
            `${provider}-${postId}`,
            provider === 'markdown' ? `content/docs/list-project/posts/${postId}.md` : null,
          ],
        );
      }
    }
    await q(
      "INSERT INTO sync_conflicts(id,provider,entity_type,entity_id,field,status) VALUES($1,'external','marketing_post','post-3','status','open'),($2,'external','marketing_post','post-6','status','resolved'),($3,'external','other_entity','post-4','status','open')",
      [randomUUID(), randomUUID(), randomUUID()],
    );
  });
});
after(async () => {
  await closeDb();
  await admin(`DROP DATABASE ${dbName}`);
});

// Count real PostgreSQL client calls without replacing the database or business service.
async function counted<T>(fn: () => Promise<T>) {
  const pool = getPool();
  const originalQueries = new Map<any, any>();
  let calls = 0;
  const acquire = (client: any) => {
    if (originalQueries.has(client)) return;
    const query = client.query;
    originalQueries.set(client, query);
    client.query = function (...args: any[]) {
      calls++;
      return query.apply(this, args);
    };
  };
  pool.on('acquire', acquire);
  try {
    return { result: await fn(), calls };
  } finally {
    pool.off('acquire', acquire);
    for (const [client, query] of originalQueries) client.query = query;
  }
}

test('marketing pages batch associations, retain single-post shape and keep sync precedence and pagination', async () => {
  const one = await counted(() =>
    service('list_marketing_posts', { projectId, pageSize: 1 }, actor),
  );
  assert.equal(one.calls, 5);
  const all = await counted(() =>
    service('list_marketing_posts', { projectId, pageSize: 200 }, actor),
  );
  assert.equal(all.calls, 5);
  assert.equal(all.result.total, 7);
  assert.deepEqual(
    all.result.items.map((post: any) => post.id),
    postIds.slice(0, 7),
  );
  const statuses = ['synced', 'failed', 'conflict', 'conflict', 'pending', 'pending', 'synced'];
  for (let i = 0; i < all.result.items.length; i++) {
    const listed = all.result.items[i];
    const single = await service('get_marketing_post', { id: listed.id }, actor);
    assert.deepEqual(listed, single);
    assert.equal(listed.syncStatus, statuses[i]);
    assert.equal(listed.version, i + 2);
    assert.ok(listed.deliveries.every((delivery: any) => delivery.postId === listed.id));
    assert.deepEqual(
      listed.deliveries.map((delivery: any) => delivery.id),
      i === 6 ? [] : [`${listed.id}:a`, `${listed.id}:b`],
    );
    assert.deepEqual(listed.externalMappings.map((mapping: any) => mapping.externalId).sort(), [
      `external-${listed.id}`,
      `markdown-${listed.id}`,
    ]);
  }
  const second = await service('list_marketing_posts', { projectId, page: 2, pageSize: 3 }, actor);
  assert.equal(second.total, 7);
  assert.equal(second.page, 2);
  assert.equal(second.pageSize, 3);
  assert.deepEqual(
    second.items.map((post: any) => post.id),
    postIds.slice(3, 6),
  );
  const deleted = await service(
    'list_marketing_posts',
    { projectId, includeDeleted: true, pageSize: 200 },
    actor,
  );
  assert.equal(deleted.total, 8);
  assert.equal(deleted.items.at(-1).id, 'post-7');
  const empty = await counted(() =>
    service('list_marketing_posts', { projectId, page: 4, pageSize: 3 }, actor),
  );
  assert.equal(empty.calls, 1);
  assert.deepEqual(empty.result.items, []);
  const instagram = await service(
    'list_marketing_posts',
    { projectId, platform: 'Instagram', from: '2026-01-03T00:00:00Z', to: '2026-01-05T00:00:00Z' },
    actor,
  );
  assert.deepEqual(
    instagram.items.map((post: any) => post.id),
    ['post-2', 'post-3'],
  );
});

test('project pages batch flags while preserving document activity order, metadata, filtering and pagination', async () => {
  const one = await counted(() => service('list_projects', { pageSize: 1 }, actor));
  assert.ok(one.calls <= 2);
  const all = await counted(() =>
    service('list_projects', { pageSize: 200, includeDeleted: true }, actor),
  );
  assert.ok(all.calls <= 2);
  assert.deepEqual(
    all.result.items.map((project: any) => project.id),
    ['project-0', 'project-2', 'project-1'],
  );
  assert.deepEqual(
    all.result.items.map((project: any) => [project.archived, project.deleted]),
    [
      [true, false],
      [true, false],
      [false, true],
    ],
  );
  const first = all.result.items[0];
  assert.equal(first.updatedAt, '2026-02-01T00:00:00.000Z');
  assert.equal(first.metadataUpdatedAt, '2026-01-01T00:00:00.000Z');
  assert.equal(first.accent, 'blue');
  assert.equal(first.version, 1);
  const page = await service('list_projects', { page: 2, pageSize: 1 }, actor);
  assert.equal(page.total, 2);
  assert.deepEqual(
    page.items.map((project: any) => project.id),
    ['project-2'],
  );
  const unarchived = await service(
    'list_projects',
    { archived: false, includeDeleted: true },
    actor,
  );
  assert.deepEqual(
    unarchived.items.map((project: any) => project.id),
    ['project-1'],
  );
  const empty = await counted(() => service('list_projects', { q: 'missing' }, actor));
  assert.equal(empty.calls, 1);
  assert.deepEqual(empty.result.items, []);
});

test('home counts each entity once across open conflicts and failed jobs, including conflicts without any outbox', async () => {
  invalidateHomeCache();
  const before = (await service('get_home', {}, actor)).summary.syncErrors;
  await withDb((q) =>
    q(
      "INSERT INTO sync_conflicts(id,provider,entity_type,entity_id,field,status) VALUES($1,'external','marketing_post','claim-without-outbox','status','open')",
      [randomUUID()],
    ),
  );
  invalidateHomeCache();
  assert.equal((await service('get_home', {}, actor)).summary.syncErrors, before + 1);
  await withDb(async (q) => {
    await q(
      "INSERT INTO sync_conflicts(id,provider,entity_type,entity_id,field,status) VALUES($1,'markdown','marketing_post','claim-without-outbox','body','open'),($2,'external','marketing_post','resolved-only','status','resolved')",
      [randomUUID(), randomUUID()],
    );
    for (const [entityId, provider, status] of [
      ['claim-without-outbox', 'external', 'failed'],
      ['claim-without-outbox', 'markdown', 'conflict'],
      ['post-1', 'another-provider', 'failed'],
      ['succeeded-only', 'external', 'succeeded'],
    ])
      await q(
        "INSERT INTO sync_outbox(id,entity_type,entity_id,entity_version,provider,payload,status) VALUES($1,'marketing_post',$2,1,$3,'{}',$4)",
        [randomUUID(), entityId, provider, status],
      );
  });
  invalidateHomeCache();
  assert.equal((await service('get_home', {}, actor)).summary.syncErrors, before + 1);
});

test('document pins use positive numeric order before true and preserve recent documents without exposing marketing originals on home', async () => {
  const fixtures = [
    { id: 'pin-one', fixed: 1, updated: '2026-01-01', created: '2026-01-01' },
    { id: 'pin-two', fixed: 2, updated: '2026-01-01', created: '2026-01-01' },
    { id: 'pin-ten', fixed: 10, updated: '2026-01-01', created: '2026-01-01' },
    { id: 'pin-true', fixed: true, updated: '2026-01-01', created: '2026-01-01' },
    {
      id: 'not-pin-malformed-string',
      fixed: 'not-a-number',
      updated: '2026-05-01',
      created: '2026-05-01',
    },
    { id: 'not-pin-numeric-string', fixed: '1', updated: '2026-04-01', created: '2026-04-01' },
    { id: 'not-pin-false', fixed: false, updated: '2026-03-01', created: '2026-03-01' },
    { id: 'not-pin-regular', updated: '2026-02-01', created: '2026-01-04' },
    { id: 'not-pin-negative', fixed: -1, updated: '2026-02-01', created: '2026-01-03' },
    { id: 'not-pin-zero', fixed: 0, updated: '2026-02-01', created: '2026-01-02' },
  ];
  await withDb(async (q) => {
    // Inserting in reverse order verifies SQL ordering rather than fixture insertion order.
    for (const item of [...fixtures].reverse()) {
      const metadata = 'fixed' in item ? { fixed: item.fixed } : {};
      await q(
        'INSERT INTO documents(id,project_id,title,href,source_path,metadata,updated_at,created_at) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8)',
        [
          item.id,
          'sorted-docs',
          item.id,
          `/docs/sorted-docs/${item.id}`,
          `content/docs/sorted-docs/${item.id}.md`,
          JSON.stringify(metadata),
          item.updated,
          item.created,
        ],
      );
    }
    await q(
      "INSERT INTO documents(id,project_id,title,href,source_path,metadata,updated_at,created_at) VALUES('marketing-original','sorted-docs','Marketing original','/docs/sorted-docs/marketing-original','content/docs/sorted-docs/posts/marketing-original.md','{\"excludeFromHome\":true}','2031-01-01','2031-01-01')",
    );
  });
  const listed = await service(
    'list_documents',
    { projectId: 'sorted-docs', pageSize: 200 },
    actor,
  );
  assert.equal(listed.total, fixtures.length + 1);
  assert.ok(listed.items.some((item: any) => item.id === 'marketing-original'));
  assert.deepEqual(
    listed.items.map((item: any) => item.id),
    [
      ...fixtures.slice(0, 4).map((item) => item.id),
      'marketing-original',
      ...fixtures.slice(4).map((item) => item.id),
    ],
  );
  invalidateHomeCache();
  const home = await service('get_home', {}, actor);
  assert.ok(!home.documents.some((item: any) => item.id === 'marketing-original'));
  assert.deepEqual(
    home.documents.slice(0, 4).map((item: any) => item.id),
    fixtures.slice(0, 4).map((item) => item.id),
  );
  const page = await service(
    'list_documents',
    { projectId: 'sorted-docs', page: 2, pageSize: 2 },
    actor,
  );
  assert.equal(page.total, fixtures.length + 1);
  assert.deepEqual(
    page.items.map((item: any) => item.id),
    ['pin-ten', 'pin-true'],
  );
});
