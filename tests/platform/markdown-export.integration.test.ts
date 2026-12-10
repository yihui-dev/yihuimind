import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '../../scripts/platform/migrate.mjs';
import { closeDb, withDb } from '../../src/lib/db';
import { tokenDigest } from '../../src/lib/platform/auth';
import { service } from '../../src/lib/platform/service';
import { GET as exportMarkdown } from '../../src/app/api/marketing-schedule/[id]/markdown/route';

const base = new URL(
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@127.0.0.1:5432/yihuimind_test',
);
if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
  throw new Error('Markdown export tests require disposable loopback PostgreSQL');
const dbName = `mind_markdown_${randomUUID().replaceAll('-', '')}`,
  adminUrl = new URL(base),
  url = new URL(base);
adminUrl.pathname = '/postgres';
url.pathname = `/${dbName}`;
process.env.DATABASE_URL = url.href;
const actor = { id: 'synthetic-markdown-owner', scopes: ['read', 'marketing:write'] },
  readerToken = 'synthetic-markdown-reader-token',
  writerToken = 'synthetic-markdown-writer-token';
before(async () => {
  const client = new pg.Client({ connectionString: adminUrl.href });
  await client.connect();
  await client.query(`CREATE DATABASE ${dbName}`);
  await client.end();
  await migrate(url.href);
  process.env.YIHUIMIND_SERVICE_TOKENS = JSON.stringify([
    { id: 'synthetic-markdown-reader', sha256: tokenDigest(readerToken), scopes: ['read'] },
    {
      id: 'synthetic-markdown-writer',
      sha256: tokenDigest(writerToken),
      scopes: ['marketing:write'],
    },
  ]);
});
after(async () => {
  await closeDb();
  const client = new pg.Client({ connectionString: adminUrl.href });
  await client.connect();
  await client.query(`DROP DATABASE ${dbName}`);
  await client.end();
});
async function create() {
  return service(
    'create_marketing_post',
    {
      id: `synthetic-export-${randomUUID()}`,
      projectId: 'synthetic-export-project',
      title: 'Synthetic export title',
      body: 'Synthetic canonical body\nSecond synthetic line',
      commentContent: 'Synthetic canonical comment',
      language: 'English',
      expectedVersion: 0,
      idempotencyKey: randomUUID(),
      deliveries: [
        { platform: 'X', scheduledAt: '2026-11-19T13:45:00+08:00' },
        { platform: 'Threads', scheduledAt: '2026-11-20T14:00:00+08:00' },
      ],
    },
    actor,
  );
}
function get(id: string, token = readerToken, query = '') {
  return exportMarkdown(
    new Request(
      `http://localhost/api/marketing-schedule/${encodeURIComponent(id)}/markdown${query}`,
      { headers: token ? { Authorization: `Bearer ${token}` } : {} },
    ),
    { params: Promise.resolve({ id }) },
  );
}

test('new database posts expose a canonical Markdown export with body and distinct delivery dates', async () => {
  const created = await create(),
    post = await service('get_marketing_post', { id: created.id }, actor);
  assert.equal(post.docUrl, `/api/marketing-schedule/${encodeURIComponent(post.id)}/markdown`);
  assert.equal(post.href, `/marketing?post=${encodeURIComponent(post.id)}`);
  assert.equal(created.docUrl, post.docUrl);
  const listed = await service(
    'list_marketing_posts',
    { projectId: 'synthetic-export-project' },
    actor,
  );
  assert.equal(listed.items.find((item: any) => item.id === post.id).docUrl, post.docUrl);
  const response = await get(post.id, readerToken, '?path=/synthetic/unread-local-file.md');
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Content-Type'), 'text/plain; charset=utf-8');
  assert.match(response.headers.get('Content-Disposition')!, /^inline;.*\.md"$/);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(response.headers.get('X-Content-Type-Options'), 'nosniff');
  const markdown = await response.text();
  assert.ok(markdown.includes(post.body));
  assert.ok(markdown.includes(post.commentContent));
  assert.match(markdown, /数据库导出.*手写备注/);
  const deliveries = JSON.parse(/^deliveries: (.*)$/m.exec(markdown)![1]);
  assert.equal(deliveries[post.deliveries[0].id].scheduled_at, '2026-11-19T05:45:00.000Z');
  assert.equal(deliveries[post.deliveries[1].id].scheduled_at, '2026-11-20T06:00:00.000Z');
});
test('legacy documents retain their original docUrl while export routes reject missing read permission and unknown IDs', async () => {
  const post = await create(),
    legacy = '/docs/synthetic-existing-post';
  await withDb((q) =>
    q('UPDATE marketing_posts SET legacy_href=$2 WHERE id=$1', [post.id, legacy]),
  );
  assert.equal((await service('get_marketing_post', { id: post.id }, actor)).docUrl, legacy);
  assert.equal((await get(post.id, writerToken)).status, 403);
  assert.equal((await get(post.id, '')).status, 401);
  assert.equal((await get('../../synthetic-unread-local-file.md')).status, 404);
  assert.equal((await get('synthetic-missing-id')).status, 404);
});
