import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { canonicalPost } from '../../src/lib/platform/sync';
import { markdownFields, updateMarkdown, MarkdownAdapter } from '../../scripts/platform/adapters';

const post = {
  id: 'synthetic-topic',
  version: 1,
  title: 'Synthetic topic',
  body: 'Synthetic body',
  commentContent: 'Synthetic comment',
  status: 'scheduled',
  language: 'English',
  assetUrls: [],
  markdownPath: 'content/docs/synthetic/existing-name.md',
  deliveries: [
    {
      id: 'synthetic:x',
      platform: 'X',
      status: 'scheduled',
      scheduledAt: '2026-11-19T05:45:00.000Z',
      timezone: 'Asia/Shanghai',
    },
    {
      id: 'synthetic:ig',
      platform: 'Instagram',
      status: 'pending_review',
      scheduledAt: '2026-11-20T06:00:00.000Z',
      timezone: 'Asia/Shanghai',
    },
  ],
};
function front(markdown: string, key: string, value: unknown) {
  return markdown.replace(new RegExp(`^${key}:.*$`, 'm'), `${key}: ${JSON.stringify(value)}`);
}
test('Markdown round trip preserves differentiated schedules, statuses and handwritten frontmatter and notes', () => {
  const existing =
    '---\ncustom: "Keep synthetic note"\ncustom_map:\n  note: "Keep nested note"\n---\n\n## 一楼正文\n\n```text\nOld synthetic body\n```\n\nKeep a manual body note\n\n## 复盘\n\nKeep synthetic recap\n';
  const exported = updateMarkdown(existing, post),
    read = markdownFields(exported, post);
  assert.deepEqual(read, canonicalPost(post));
  assert.match(exported, /custom: "Keep synthetic note"/);
  assert.match(exported, /custom_map:\n  note: "Keep nested note"/);
  assert.match(exported, /Keep a manual body note/);
  assert.match(exported, /Keep synthetic recap/);
  assert.equal(updateMarkdown(exported, post), exported);
});
test('a per-delivery Markdown edit changes only its stable ID', () => {
  const exported = updateMarkdown('', post),
    entries = JSON.parse(/^deliveries: (.*)$/m.exec(exported)![1]);
  entries['synthetic:ig'] = { scheduled_at: '2026-11-22T10:00:00+08:00', status: 'approved' };
  const read = markdownFields(front(exported, 'deliveries', entries), post);
  assert.equal(read['delivery:synthetic:ig:scheduledAt'], '2026-11-22T02:00:00.000Z');
  assert.equal(read['delivery:synthetic:ig:status'], 'approved');
  assert.equal(read['delivery:synthetic:x:scheduledAt'], post.deliveries[0].scheduledAt);
  assert.equal(read['delivery:synthetic:x:status'], 'scheduled');
});
test('all_deliveries explicitly reschedules every delivery and is consumed by the next export', () => {
  const edited = front(updateMarkdown('', post), 'all_deliveries', {
      scheduled_at: '2026-11-23T09:00:00+08:00',
      status: 'draft',
    }),
    read = markdownFields(edited, post);
  for (const d of post.deliveries) {
    assert.equal(read[`delivery:${d.id}:scheduledAt`], '2026-11-23T01:00:00.000Z');
    assert.equal(read[`delivery:${d.id}:status`], 'draft');
  }
  const next = updateMarkdown(edited, {
    ...post,
    deliveries: post.deliveries.map((d) => ({
      ...d,
      status: read[`delivery:${d.id}:status`],
      scheduledAt: read[`delivery:${d.id}:scheduledAt`],
    })),
  });
  assert.match(next, /^all_deliveries: null$/m);
});
test('legacy single values refuse implicit broadcasts over differentiated deliveries', () => {
  assert.throws(
    () => markdownFields('---\nscheduled_at: "2026-11-19 13:45"\n---\n', post),
    /ambiguous/,
  );
  assert.throws(() => markdownFields('---\nstatus: "已定时"\n---\n', post), /ambiguous/);
  const explicit =
    '---\nscheduled_at: "2026-11-19 13:45"\nstatus: "已定时"\nall_deliveries: {"scheduled_at":null,"status":"draft"}\n---\n';
  const read = markdownFields(explicit, post);
  for (const d of post.deliveries) {
    assert.equal(read[`delivery:${d.id}:scheduledAt`], null);
    assert.equal(read[`delivery:${d.id}:status`], 'draft');
  }
});
test('unambiguous legacy documents and CRLF documents remain readable', () => {
  const single = { ...post, deliveries: [post.deliveries[0]] },
    legacy =
      '---\r\ncustom: "Keep CRLF note"\r\nscheduled_at: "2026-11-19 13:45"\r\nstatus: "已定时"\r\n---\r\n\r\n## 一楼正文\r\n\r\n```text\r\nOld synthetic body\r\n```\r\n\r\nKeep CRLF body note\r\n';
  assert.equal(
    markdownFields(legacy, single)['delivery:synthetic:x:scheduledAt'],
    '2026-11-19T05:45:00.000Z',
  );
  const exported = updateMarkdown(legacy, single);
  assert.equal((exported.match(/Old synthetic body/g) ?? []).length, 0);
  assert.match(exported, /Keep CRLF note/);
  assert.match(exported, /Keep CRLF body note/);
  assert.deepEqual(markdownFields(exported, single), canonicalPost(single));
});
test('unknown stable delivery IDs and invalid structured statuses require reconciliation', () => {
  const exported = updateMarkdown('', post);
  assert.throws(
    () => markdownFields(front(exported, 'deliveries', { unknown: { scheduled_at: null } }), post),
    /unknown delivery/,
  );
  assert.throws(
    () =>
      markdownFields(front(exported, 'deliveries', { 'synthetic:x': { status: 'made-up' } }), post),
    /status is invalid/,
  );
});
test('adapter keeps the original Markdown path and refuses an external edit before overwrite', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'markdown-roundtrip-'));
  try {
    await fs.mkdir(path.join(root, 'content/docs/synthetic'), { recursive: true });
    const target = path.join(root, post.markdownPath);
    await fs.writeFile(target, updateMarkdown('', post));
    const adapter = new MarkdownAdapter(root),
      receipt = await adapter.write({
        id: 'synthetic-job',
        payload: post,
        mapping: { external_path: post.markdownPath, baseline: canonicalPost(post) },
      });
    assert.equal(receipt.externalPath, post.markdownPath);
    assert.equal(
      (await adapter.read(post))!.fields['delivery:synthetic:ig:scheduledAt'],
      post.deliveries[1].scheduledAt,
    );
    const edited = front(await fs.readFile(target, 'utf8'), 'deliveries', {
      'synthetic:ig': { scheduled_at: '2026-11-24T00:00:00Z', status: 'pending_review' },
    });
    await fs.writeFile(target, edited);
    await assert.rejects(
      adapter.write({
        id: 'synthetic-job2',
        payload: post,
        mapping: { external_path: post.markdownPath, baseline: canonicalPost(post) },
      }),
      /changed since baseline/,
    );
    assert.equal(await fs.readFile(target, 'utf8'), edited);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
