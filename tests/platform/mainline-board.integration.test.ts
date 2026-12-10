import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

import { migrate } from '../../scripts/platform/migrate.mjs';
import { closeDb, withDb } from '../../src/lib/db';
import {
  compareMainlineTasks,
  computeTaskReorder,
  extractProjectTag,
  inferMainlineScope,
  parseWeeklyBoardHtml,
  type MainlineTask,
} from '../../src/lib/mainline-board';
import { authenticateToken, tokenDigest } from '../../src/lib/platform/auth';
import { service } from '../../src/lib/platform/service';
import { POST as mcpPost } from '../../src/app/mcp/route';

const base = new URL(
  process.env.TEST_DATABASE_URL ?? 'postgresql://postgres@127.0.0.1:5432/yihuimind_test',
);
if (!['localhost', '127.0.0.1', '[::1]'].includes(base.hostname)) {
  throw new Error('Tests may only use a temporary loopback PostgreSQL');
}
const dbName = `mind_board_${randomUUID().replaceAll('-', '')}`;
const adminUrl = new URL(base);
adminUrl.pathname = '/postgres';
const url = new URL(base);
url.pathname = `/${dbName}`;
process.env.DATABASE_URL = url.href;

const writer = {
  id: 'mainline-board-writer',
  scopes: ['read', 'projects:write'],
};
const reader = {
  id: 'mainline-board-reader',
  scopes: ['read'],
};
const key = () => randomUUID();
const writeToken = 'mainline-board-write-token-sufficient-length';
const readToken = 'mainline-board-read-token-sufficient-length';

before(async () => {
  const client = new pg.Client({ connectionString: adminUrl.href });
  await client.connect();
  await client.query(`CREATE DATABASE ${dbName}`);
  await client.end();
  await migrate(url.href);
  process.env.YIHUIMIND_SERVICE_TOKENS = JSON.stringify([
    {
      id: 'board-writer',
      sha256: tokenDigest(writeToken),
      scopes: writer.scopes,
    },
    {
      id: 'board-reader',
      sha256: tokenDigest(readToken),
      scopes: reader.scopes,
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

async function rpc(method: string, params: Record<string, unknown> = {}, bearer = writeToken) {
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

test('parseWeeklyBoardHtml extracts cards with accurate statuses and scopes from weekly HTML', async () => {
  const html = `
    <section class="day" data-date="2026-12-07">
      <article class="task" data-task-id="mon-demo-1">
        <h3>【Acme Studio】发布 Token Diff 引擎</h3>
        <div class="status active">执行中</div>
      </article>
      <article class="task" data-task-id="mon-demo-2">
        <h3>【个人内容】录制开源演示视频</h3>
        <div class="status">待开发</div>
      </article>
    </section>
    <section class="day" data-date="2026-12-09">
      <article class="task" data-task-id="wed-review">
        <h3>【Nova CLI】完成 MCP 协议验收</h3>
        <div class="status done">已完成</div>
      </article>
    </section>
  `;
  const parsed = parseWeeklyBoardHtml(html);

  assert.equal(parsed.length, 3);
  assert.equal(parsed.filter((item) => item.status === 'in_progress').length, 1);
  assert.equal(parsed.filter((item) => item.status === 'todo').length, 1);
  assert.equal(parsed.filter((item) => item.status === 'done').length, 1);
  assert.equal(parsed.filter((item) => item.scope === 'company').length, 2);
  assert.equal(parsed.filter((item) => item.scope === 'personal').length, 1);

  const review = parsed.find((item) => item.id === 'wed-review');
  assert.ok(review);
  assert.equal(review.taskDate, '2026-12-09');
  assert.equal(review.projectTag, 'Nova CLI');
  assert.equal(review.scope, 'company');
});

test('mainline task service enforces tag extraction, scope inference, week filter, optimistic lock, idempotency and soft delete', async () => {
  assert.equal(extractProjectTag('【Nova CLI】优化报告 UI'), 'Nova CLI');
  assert.equal(inferMainlineScope('个人内容', '【个人内容】录完教程'), 'personal');
  assert.equal(inferMainlineScope('Acme Studio', '【Acme Studio】API 测试'), 'company');

  const createKey = key();
  const createdCompany = await service(
    'create_mainline_task',
    {
      taskDate: '2026-11-24',
      title: '【Acme Studio】上线新引导流程',
      expectedVersion: 0,
      idempotencyKey: createKey,
    },
    writer,
  );
  assert.equal(createdCompany.projectTag, 'Acme Studio');
  assert.equal(createdCompany.scope, 'company');
  assert.equal(createdCompany.status, 'todo');
  assert.equal(createdCompany.version, 1);

  // Idempotent replay returns exact same row without duplicate insert
  const replayed = await service(
    'create_mainline_task',
    {
      taskDate: '2026-11-24',
      title: '【Acme Studio】上线新引导流程',
      expectedVersion: 0,
      idempotencyKey: createKey,
    },
    writer,
  );
  assert.equal(replayed.id, createdCompany.id);

  const createdPersonal = await service(
    'create_mainline_task',
    {
      taskDate: '2026-11-25',
      title: '【个人内容】撰写架构复盘文章',
      status: 'in_progress',
      expectedVersion: 0,
      idempotencyKey: key(),
    },
    writer,
  );
  assert.equal(createdPersonal.scope, 'personal');

  // Week filter accepts any day in week and returns Monday-Sunday tasks
  const weekList = await service('list_mainline_tasks', { week: '2026-11-26' }, reader);
  assert.equal(weekList.from, '2026-11-23');
  assert.equal(weekList.to, '2026-11-29');
  assert.equal(weekList.items.length, 2);

  const companyOnly = await service(
    'list_mainline_tasks',
    { week: '2026-11-23', scope: 'company' },
    reader,
  );
  assert.equal(companyOnly.items.length, 1);
  assert.equal(companyOnly.items[0].id, createdCompany.id);

  // Update status and title; projectTag updates when new title has 【...】
  const updated = await service(
    'update_mainline_task',
    {
      id: createdCompany.id,
      expectedVersion: 1,
      status: 'done',
      title: '【Nova CLI】完成首页引导联动',
      idempotencyKey: key(),
    },
    writer,
  );
  assert.equal(updated.status, 'done');
  assert.equal(updated.projectTag, 'Nova CLI');
  assert.equal(updated.version, 2);

  // Stale expectedVersion rejected with 409 version_conflict
  await assert.rejects(
    service(
      'update_mainline_task',
      {
        id: createdCompany.id,
        expectedVersion: 1,
        status: 'todo',
        idempotencyKey: key(),
      },
      writer,
    ),
    { code: 'version_conflict' },
  );

  // Read-only actor cannot mutate
  await assert.rejects(
    service(
      'update_mainline_task',
      {
        id: createdCompany.id,
        expectedVersion: 2,
        status: 'todo',
        idempotencyKey: key(),
      },
      reader,
    ),
    { code: 'forbidden' },
  );

  // Soft delete removes from default list and blocks further updates
  const deleted = await service(
    'delete_mainline_task',
    {
      id: createdCompany.id,
      expectedVersion: 2,
      idempotencyKey: key(),
    },
    writer,
  );
  assert.equal(deleted.deleted, true);

  const afterDelete = await service('list_mainline_tasks', { week: '2026-11-23' }, reader);
  assert.equal(afterDelete.items.length, 1);
  assert.equal(afterDelete.items[0].id, createdPersonal.id);

  await assert.rejects(
    service(
      'update_mainline_task',
      {
        id: createdCompany.id,
        expectedVersion: 3,
        status: 'todo',
        idempotencyKey: key(),
      },
      writer,
    ),
    { code: 'deleted' },
  );

  const auditRows = await withDb((q) =>
    q(
      "SELECT action FROM change_events WHERE entity_type='mainline_task' AND entity_id=$1 ORDER BY created_at",
      [createdCompany.id],
    ),
  );
  assert.deepEqual(
    auditRows.rows.map((r) => r.action),
    ['create_mainline_task', 'update_mainline_task', 'delete_mainline_task'],
  );
});

test('MCP exposes mainline board tools with read vs projects:write scoping', async () => {
  assert.equal(authenticateToken(writeToken).id, 'board-writer');

  const writeTools = await rpc('tools/list', {}, writeToken);
  const writeNames = writeTools.body.result.tools.map((t: any) => t.name);
  assert.equal(writeNames.length, 13);
  assert.ok(writeNames.includes('list_mainline_tasks'));
  assert.ok(writeNames.includes('create_mainline_task'));
  assert.ok(writeNames.includes('update_mainline_task'));
  assert.ok(writeNames.includes('delete_mainline_task'));

  const readTools = await rpc('tools/list', {}, readToken);
  const readNames = readTools.body.result.tools.map((t: any) => t.name);
  assert.equal(readNames.length, 8);
  assert.ok(readNames.includes('list_mainline_tasks'));
  assert.ok(!readNames.includes('create_mainline_task'));

  const created = await rpc('tools/call', {
    name: 'create_mainline_task',
    arguments: {
      taskDate: '2026-12-01',
      title: '【Acme Studio】MCP 工具写入测试',
      expectedVersion: 0,
      idempotencyKey: key(),
    },
  });
  assert.ok(!created.body.result.isError, JSON.stringify(created.body));
  const task = created.body.result.structuredContent;
  assert.equal(task.taskDate, '2026-12-01');
  assert.equal(task.version, 1);

  const updated = await rpc('tools/call', {
    name: 'update_mainline_task',
    arguments: {
      id: task.id,
      expectedVersion: task.version,
      status: 'in_progress',
      idempotencyKey: key(),
    },
  });
  assert.ok(!updated.body.result.isError, JSON.stringify(updated.body));
  assert.equal(updated.body.result.structuredContent.status, 'in_progress');
});

test('computeTaskReorder handles same-day reorder, done-at-bottom sink, cross-day moves, hidden task preservation and no-ops', () => {
  const mkTask = (
    id: string,
    taskDate: string,
    sortOrder: number,
    overrides: Partial<MainlineTask> = {},
  ): MainlineTask => ({
    id,
    taskDate,
    title: `【Acme Studio】${id}`,
    projectTag: 'Acme Studio',
    scope: 'company',
    status: 'todo',
    sortOrder,
    version: 1,
    createdAt: '2026-11-23T00:00:00.000Z',
    updatedAt: '2026-11-23T00:00:00.000Z',
    deletedAt: null,
    ...overrides,
  });

  // compareMainlineTasks always places done cards after active cards on the same day
  const doneFirst = mkTask('a', '2026-11-23', 0, { status: 'done' });
  const activeLater = mkTask('b', '2026-11-23', 5, { status: 'todo' });
  assert.deepEqual(
    [doneFirst, activeLater].sort(compareMainlineTasks).map((t) => t.id),
    ['b', 'a'],
  );

  const baseTasks = [
    mkTask('mon-1', '2026-11-23', 0, { version: 2 }),
    mkTask('mon-2', '2026-11-23', 1, {
      projectTag: 'Nova CLI',
      status: 'in_progress',
      version: 3,
    }),
    mkTask('mon-3', '2026-11-23', 2, { version: 1 }),
    mkTask('mon-done', '2026-11-23', 3, { status: 'done', version: 5 }),
    mkTask('tue-1', '2026-11-24', 0, { version: 4 }),
    mkTask('tue-done', '2026-11-24', 1, { status: 'done', version: 6 }),
  ];

  // No-op when dropping on itself or back in exact same order
  assert.equal(computeTaskReorder(baseTasks, 'mon-1', '2026-11-23', 'mon-1'), null);
  assert.equal(computeTaskReorder(baseTasks, 'mon-1', '2026-11-23', 'mon-2'), null);
  assert.equal(computeTaskReorder(baseTasks, 'missing', '2026-11-23', null), null);

  // Same-day reorder: move mon-3 before mon-1 while hidden active task (mon-2) and done task stay ordered
  const sameDay = computeTaskReorder(baseTasks, 'mon-3', '2026-11-23', 'mon-1');
  assert.ok(sameDay);
  assert.deepEqual(
    sameDay.nextTasks.filter((t) => t.taskDate === '2026-11-23').map((t) => [t.id, t.sortOrder]),
    [
      ['mon-3', 0],
      ['mon-1', 1],
      ['mon-2', 2],
      ['mon-done', 3],
    ],
  );
  assert.deepEqual(sameDay.updates, [
    { id: 'mon-1', expectedVersion: 2, taskDate: '2026-11-23', sortOrder: 1 },
    { id: 'mon-2', expectedVersion: 3, taskDate: '2026-11-23', sortOrder: 2 },
    { id: 'mon-3', expectedVersion: 1, taskDate: '2026-11-23', sortOrder: 0 },
  ]);

  // Active card dropped at bottom (null) clamps above mon-done instead of moving below it
  const activeToBottom = computeTaskReorder(baseTasks, 'mon-1', '2026-11-23', null);
  assert.ok(activeToBottom);
  assert.deepEqual(
    activeToBottom.nextTasks
      .filter((t) => t.taskDate === '2026-11-23')
      .map((t) => [t.id, t.sortOrder]),
    [
      ['mon-2', 0],
      ['mon-3', 1],
      ['mon-1', 2],
      ['mon-done', 3],
    ],
  );

  // Cross-day move: move mon-1 before tue-1; source column re-indexed without gaps, tue-1 & tue-done shifted cleanly
  const crossDay = computeTaskReorder(baseTasks, 'mon-1', '2026-11-24', 'tue-1');
  assert.ok(crossDay);
  assert.deepEqual(
    crossDay.nextTasks.map((t) => [t.id, t.taskDate, t.sortOrder]),
    [
      ['mon-2', '2026-11-23', 0],
      ['mon-3', '2026-11-23', 1],
      ['mon-done', '2026-11-23', 2],
      ['mon-1', '2026-11-24', 0],
      ['tue-1', '2026-11-24', 1],
      ['tue-done', '2026-11-24', 2],
    ],
  );

  // Cross-day move of a done card lands in the target day's done bucket at the bottom
  const doneCrossDay = computeTaskReorder(baseTasks, 'mon-done', '2026-11-24', null);
  assert.ok(doneCrossDay);
  assert.deepEqual(
    doneCrossDay.nextTasks
      .filter((t) => t.taskDate === '2026-11-24')
      .map((t) => [t.id, t.sortOrder]),
    [
      ['tue-1', 0],
      ['tue-done', 1],
      ['mon-done', 2],
    ],
  );
});

test('reorder_mainline_tasks persists cross-day and same-day moves atomically with idempotency, conflict rollback and audit', async () => {
  const t1 = await service(
    'create_mainline_task',
    {
      taskDate: '2026-12-07',
      title: '【Acme Studio】周一任务一',
      expectedVersion: 0,
      idempotencyKey: key(),
    },
    writer,
  );
  const t2 = await service(
    'create_mainline_task',
    {
      taskDate: '2026-12-07',
      title: '【Acme Studio】周一任务二',
      expectedVersion: 0,
      idempotencyKey: key(),
    },
    writer,
  );
  const t3 = await service(
    'create_mainline_task',
    {
      taskDate: '2026-12-08',
      title: '【Nova CLI】周二任务一',
      expectedVersion: 0,
      idempotencyKey: key(),
    },
    writer,
  );

  // Move t1 before t3 on 2026-12-08, and keep t2 at 2026-12-07 sortOrder 0
  const reorderKey = key();
  const reordered = await service(
    'reorder_mainline_tasks',
    {
      items: [
        { id: t1.id, expectedVersion: t1.version, taskDate: '2026-12-08', sortOrder: 0 },
        { id: t2.id, expectedVersion: t2.version, taskDate: '2026-12-07', sortOrder: 0 },
        { id: t3.id, expectedVersion: t3.version, taskDate: '2026-12-08', sortOrder: 1 },
      ],
      idempotencyKey: reorderKey,
    },
    writer,
  );
  assert.equal(reordered.items.length, 3);
  assert.equal(reordered.items[0].version, 2);
  assert.equal(reordered.items[1].version, 2);
  assert.equal(reordered.items[2].version, 2);

  // Idempotent replay returns same result without double-bumping version
  const replayed = await service(
    'reorder_mainline_tasks',
    {
      items: [
        { id: t1.id, expectedVersion: t1.version, taskDate: '2026-12-08', sortOrder: 0 },
        { id: t2.id, expectedVersion: t2.version, taskDate: '2026-12-07', sortOrder: 0 },
        { id: t3.id, expectedVersion: t3.version, taskDate: '2026-12-08', sortOrder: 1 },
      ],
      idempotencyKey: reorderKey,
    },
    writer,
  );
  assert.equal(replayed.items[0].version, 2);

  const weekView = await service('list_mainline_tasks', { week: '2026-12-07' }, reader);
  assert.deepEqual(
    weekView.items.map((x: MainlineTask) => [x.id, x.taskDate, x.sortOrder]),
    [
      [t2.id, '2026-12-07', 0],
      [t1.id, '2026-12-08', 0],
      [t3.id, '2026-12-08', 1],
    ],
  );

  // Stale version on one item fails AND rolls back the entire batch
  await assert.rejects(
    service(
      'reorder_mainline_tasks',
      {
        items: [
          { id: t1.id, expectedVersion: 2, taskDate: '2026-12-09', sortOrder: 0 },
          { id: t3.id, expectedVersion: 1, taskDate: '2026-12-09', sortOrder: 1 },
        ],
        idempotencyKey: key(),
      },
      writer,
    ),
    { code: 'version_conflict' },
  );

  const afterFailedBatch = await service('list_mainline_tasks', { week: '2026-12-07' }, reader);
  assert.deepEqual(
    afterFailedBatch.items.map((x: MainlineTask) => [x.id, x.taskDate, x.sortOrder, x.version]),
    [
      [t2.id, '2026-12-07', 0, 2],
      [t1.id, '2026-12-08', 0, 2],
      [t3.id, '2026-12-08', 1, 2],
    ],
  );

  // Reject duplicate IDs and read-only actors
  await assert.rejects(
    service(
      'reorder_mainline_tasks',
      {
        items: [
          { id: t1.id, expectedVersion: 2, taskDate: '2026-12-08', sortOrder: 0 },
          { id: t1.id, expectedVersion: 2, taskDate: '2026-12-08', sortOrder: 1 },
        ],
        idempotencyKey: key(),
      },
      writer,
    ),
    { code: 'invalid_input' },
  );

  await assert.rejects(
    service(
      'reorder_mainline_tasks',
      {
        items: [{ id: t1.id, expectedVersion: 2, taskDate: '2026-12-07', sortOrder: 1 }],
        idempotencyKey: key(),
      },
      reader,
    ),
    { code: 'forbidden' },
  );

  const auditRows = await withDb((q) =>
    q(
      "SELECT action FROM change_events WHERE entity_type='mainline_task' AND entity_id=$1 ORDER BY created_at",
      [t1.id],
    ),
  );
  assert.deepEqual(
    auditRows.rows.map((r) => r.action),
    ['create_mainline_task', 'reorder_mainline_tasks'],
  );

  // Marking the first task on 2026-12-08 as done makes list_mainline_tasks return active task t3 before done task t1
  await service(
    'update_mainline_task',
    {
      id: t1.id,
      expectedVersion: 2,
      status: 'done',
      idempotencyKey: key(),
    },
    writer,
  );
  const doneLastList = await service('list_mainline_tasks', { date: '2026-12-08' }, reader);
  assert.deepEqual(
    doneLastList.items.map((x: MainlineTask) => x.id),
    [t3.id, t1.id],
  );
});
