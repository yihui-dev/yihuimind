import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import pg from 'pg';
import { migrate } from '../../scripts/platform/migrate.mjs';
import { closeDb } from '../../src/lib/db';
import { service } from '../../src/lib/platform/service';
import { tokenDigest } from '../../src/lib/platform/auth';
import { marketingScheduleFromPosts } from '../../src/lib/marketing-schedule';
import { GET } from '../../src/app/api/marketing-schedule/route';
const base = new URL(
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@127.0.0.1:5432/yihuimind_test',
);
if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
  throw new Error('Compatibility tests require a disposable loopback database');
const dbName = `mind_compat_${randomUUID().replaceAll('-', '')}`;
const adminUrl = new URL(base);
adminUrl.pathname = '/postgres';
const database = new URL(base);
database.pathname = `/${dbName}`;
process.env.DATABASE_URL = database.href;
const actor = { id: 'compat-tests', scopes: ['read', 'marketing:write'] };
const token = 'compatibility-reader-token-with-sufficient-length';
const writerToken = 'compatibility-writer-only-token-with-sufficient-length';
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
  await migrate(database.href);
  process.env.YIHUIMIND_SERVICE_TOKENS = JSON.stringify([
    { id: 'reader', sha256: tokenDigest(token), scopes: ['read'] },
    { id: 'writer-only', sha256: tokenDigest(writerToken), scopes: ['metrics:write'] },
  ]);
});
after(async () => {
  await closeDb();
  await admin(`DROP DATABASE ${dbName}`);
});
test('old cards retain platform tabs, day filters, original metadata and Markdown links without combining distinct deliveries', () => {
  const post: any = {
    id: 'legacy-topic',
    title: 'Current title',
    body: 'Current body',
    commentContent: 'Second reply',
    language: 'en',
    status: 'approved',
    assetUrls: ['https://example.com/current.webp'],
    metadata: {
      notes: 'Original handwritten note',
      contentType: '图文',
      attachments: [{ name: 'original.webp' }],
      localAssetPath: '/Volumes/private/original.webp',
    },
    href: '/marketing?post=legacy-topic',
    docUrl: '/docs/acme-studio/original',
    markdownPath: 'content/docs/acme-studio/posts/original.md',
    deliveries: [
      {
        id: 'x-delivery',
        platform: 'X',
        scheduledAt: '2026-11-17T00:30:00Z',
        status: 'approved',
        account: 'Current account',
        language: 'en',
        commentContent: 'Second reply',
        linkMode: 'comment',
      },
      {
        id: 'youtube-delivery',
        platform: 'YouTube Shorts',
        scheduledAt: '2026-11-17T00:30:00Z',
        status: 'approved',
        account: 'Current account',
        language: 'en',
        commentContent: 'Second reply',
        linkMode: 'comment',
      },
    ],
  };
  const records = marketingScheduleFromPosts([post]);
  assert.equal(records.length, 1);
  const card = records[0];
  assert.equal(card.recordId, post.id);
  assert.deepEqual(card.platforms, ['X (Twitter)', 'YouTube']);
  assert.equal(card.date, '2026-11-17');
  assert.equal(card.time, '08:30');
  assert.equal(card.scheduledAt, Date.parse('2026-11-17T00:30:00Z'));
  assert.equal(card.docUrl, post.docUrl);
  assert.equal(card.notes, post.metadata.notes);
  assert.equal(card.contentType, '图文');
  assert.deepEqual(card.attachments, post.metadata.attachments);
  assert.equal(card.localAssetPath, 'https://example.com/current.webp');
  assert.equal(card.status, '待定时 / 待发布');
  const split = marketingScheduleFromPosts([
    {
      ...post,
      deliveries: [
        post.deliveries[0],
        { ...post.deliveries[1], scheduledAt: '2026-11-18T00:30:00Z' },
      ],
    },
  ]);
  assert.equal(split.length, 2);
  assert.deepEqual(
    split.map((record) => record.date),
    ['2026-11-17', '2026-11-18'],
  );
  assert.deepEqual(
    split.map((record) => record.recordId),
    ['x-delivery', 'youtube-delivery'],
  );
});
test('the unpaged legacy refresh receives records, paged callers retain items and independent read permissions still apply', async () => {
  const post = await service(
    'create_marketing_post',
    {
      id: 'compat-api-post',
      projectId: 'acme-studio',
      title: 'Compatibility card',
      body: 'Database body',
      metadata: { notes: 'Keep this note', contentType: '图文' },
      expectedVersion: 0,
      idempotencyKey: randomUUID(),
      deliveries: [{ platform: 'X', scheduledAt: '2026-11-17T00:30:00Z' }],
    },
    actor,
  );
  const response = await GET(
    new Request('http://localhost/api/marketing-schedule', {
      headers: { Authorization: `Bearer ${token}` },
    }),
  );
  assert.equal(response.status, 200);
  const legacy = await response.json();
  assert.equal(legacy.records.length, 1);
  assert.equal(legacy.records[0].bodyContent, 'Database body');
  assert.equal(legacy.records[0].notes, 'Keep this note');
  assert.equal(legacy.records[0].docUrl, post.docUrl);
  const paged = await GET(
    new Request('http://localhost/api/marketing-schedule?page=1&pageSize=200', {
      headers: { Authorization: `Bearer ${token}` },
    }),
  );
  assert.equal(paged.status, 200);
  const canonical = await paged.json();
  assert.equal(canonical.items[0].id, post.id);
  assert.equal(canonical.items[0].deliveries[0].platform, 'X');
  assert.equal(
    (
      await GET(
        new Request('http://localhost/api/marketing-schedule', {
          headers: { Authorization: `Bearer ${writerToken}` },
        }),
      )
    ).status,
    403,
  );
  assert.equal((await GET(new Request('http://localhost/api/marketing-schedule'))).status, 401);
});
