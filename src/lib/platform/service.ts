import { createHash, randomUUID } from 'node:crypto';
import fsSync from 'node:fs';
import path from 'node:path';
import { getWorkspaceTimezone } from '../config';
import { getDbMode, queryDb, withDb, withTransaction, type QueryFn } from '../db';
import {
  MAINLINE_SCOPES,
  MAINLINE_STATUSES,
  extractProjectTag,
  getWeekMondayStr,
  inferMainlineScope,
  shiftDateStr,
  type MainlineScope,
  type MainlineStatus,
  type MainlineTask,
} from '../mainline-board';
import { documentTrashId, folderTrashId, trashItemKey, type TrashItem } from '../trash';
import { readTrashWithQuery } from '../trash-store';
export type Actor = { id: string; scopes: string[] };
export class PlatformError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details: unknown = null,
  ) {
    super(message);
    this.name = 'PlatformError';
  }
}
export function requireScope(actor: Actor, scope: string) {
  if (
    !actor?.id ||
    !Array.isArray(actor.scopes) ||
    (!actor.scopes.includes(scope) && !actor.scopes.includes('*'))
  )
    throw new PlatformError(403, 'forbidden', `Missing scope: ${scope}`);
}
export const internalReader: Actor = { id: 'server-render', scopes: ['read'] };
const statuses = [
  'draft',
  'pending_review',
  'approved',
  'scheduled',
  'published',
  'cancelled',
  'failed',
];
const json = (x: unknown) => JSON.stringify(x ?? null);
export const stableHash = (value: unknown): string =>
  createHash('sha256')
    .update(typeof value === 'string' ? value : stableJson(value))
    .digest('hex');
function stableJson(x: unknown): string {
  if (Array.isArray(x)) return `[${x.map(stableJson).join(',')}]`;
  if (x && typeof x === 'object')
    return `{${Object.keys(x)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stableJson((x as Record<string, unknown>)[k])}`)
      .join(',')}}`;
  return JSON.stringify(x) ?? 'null';
}
function text(x: unknown, key: string, required = true) {
  if (typeof x !== 'string' || (required && !x.trim()) || x.length > 1000000)
    throw new PlatformError(400, 'invalid_input', `${key} must be text`);
  return x;
}
function id(x: unknown, key = 'id') {
  const v = text(x, key);
  if (v.length > 300) throw new PlatformError(400, 'invalid_input', `${key} too long`);
  return v;
}
function version(value: unknown) {
  if (!Number.isInteger(value) || Number(value) < 0)
    throw new PlatformError(400, 'expected_version_required', 'expectedVersion is required');
  return Number(value);
}
function dateValue(x: unknown, nullable = false): string | null {
  if (x == null && nullable) return null;
  const v = new Date(String(x));
  if (!Number.isFinite(v.getTime())) throw new PlatformError(400, 'invalid_date', 'Invalid date');
  return v.toISOString();
}
function calendarDate(x: unknown) {
  if (
    typeof x !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}$/.test(x) ||
    new Date(`${x}T00:00:00Z`).toISOString().slice(0, 10) !== x
  )
    throw new PlatformError(400, 'invalid_date', 'Expected YYYY-MM-DD');
  return x;
}
function iso(x: unknown) {
  return x instanceof Date ? x.toISOString() : x;
}
function pager(input: Record<string, any>) {
  return {
    page: Math.max(1, Math.floor(Number(input.page) || 1)),
    pageSize: Math.max(1, Math.min(1000, Math.floor(Number(input.pageSize) || 50))),
  };
}
function expect(row: Record<string, any>, expected: unknown) {
  if (row.version !== version(expected))
    throw new PlatformError(409, 'version_conflict', 'Record changed; refresh before saving', {
      id: row.id,
      expectedVersion: expected,
      currentVersion: row.version,
      current: row,
    });
}
async function requiredRow(q: QueryFn, table: string, key: string, lock = false) {
  const rows = await q(`SELECT * FROM ${table} WHERE id=$1${lock ? ' FOR UPDATE' : ''}`, [id(key)]);
  if (!rows.rows[0]) throw new PlatformError(404, 'not_found', 'Record not found', { id: key });
  return rows.rows[0];
}
export async function audit(
  q: QueryFn,
  op: string,
  actor: Actor,
  action: string,
  type: string,
  entityId: string,
  before: unknown,
  after: unknown,
) {
  await q(
    'INSERT INTO change_events(id,operation_id,actor_id,action,entity_type,entity_id,before_value,after_value) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8::jsonb)',
    [randomUUID(), op, actor.id, action, type, entityId, json(before), json(after)],
  );
}
export async function mutate(
  action: string,
  input: Record<string, any>,
  actor: Actor,
  scope: string,
  fn: (q: QueryFn, op: string) => Promise<any>,
) {
  requireScope(actor, scope);
  if (input.preview)
    return withTransaction(async (q) => {
      await q('SAVEPOINT preview');
      const result = await fn(q, randomUUID());
      await q('ROLLBACK TO SAVEPOINT preview');
      return { ...result, preview: true };
    });
  const key = id(input.idempotencyKey, 'idempotencyKey');
  const hash = stableHash({ action, input });
  return withTransaction(async (q) => {
    await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [`${actor.id}:${key}`]);
    const old = (
      await q('SELECT * FROM idempotency_keys WHERE actor_id=$1 AND key=$2', [actor.id, key])
    ).rows[0];
    if (old) {
      if (old.request_hash !== hash)
        throw new PlatformError(
          409,
          'idempotency_conflict',
          'This key was already used for a different request',
        );
      return old.response;
    }
    const result = await fn(q, randomUUID());
    await q(
      'INSERT INTO idempotency_keys(actor_id,key,request_hash,response) VALUES($1,$2,$3,$4::jsonb)',
      [actor.id, key, hash, json(result)],
    );
    return JSON.parse(json(result));
  });
}
function delivery(row: Record<string, any>) {
  return {
    id: row.id,
    postId: row.post_id,
    platform: row.platform,
    account: row.account,
    language: row.language,
    scheduledAt: iso(row.scheduled_at),
    timezone: row.timezone,
    status: row.status,
    nativeScheduled: row.native_scheduled,
    platformSyncStatus: row.platform_sync_status,
    linkMode: row.link_mode,
    commentContent: row.comment_content,
    publishedUrl: row.published_url,
    metadata: row.metadata,
    version: row.version,
    updatedAt: iso(row.updated_at),
  };
}
function postView(
  p: Record<string, any>,
  ds: ReturnType<typeof delivery>[],
  conflicts: boolean,
  pending: Record<string, any>[],
  externalMappings: Record<string, any>[],
) {
  return {
    externalMappings,
    id: p.id,
    projectId: p.project_id,
    title: p.title,
    body: p.body,
    bodyContent: p.body,
    commentContent: p.comment_content,
    language: p.language,
    status: p.status,
    assetUrls: p.asset_urls,
    metadata: p.metadata,
    markdownPath: p.markdown_path,
    docUrl: p.legacy_href || `/api/marketing-schedule/${encodeURIComponent(p.id)}/markdown`,
    href: p.legacy_href || `/marketing?post=${encodeURIComponent(p.id)}`,
    version: p.version,
    createdAt: iso(p.created_at),
    updatedAt: iso(p.updated_at),
    deletedAt: iso(p.deleted_at),
    deliveries: ds,
    syncStatus:
      conflicts || pending.some((x) => x.status === 'conflict')
        ? 'conflict'
        : pending.some((x) => x.status === 'failed')
          ? 'failed'
          : pending.length
            ? 'pending'
            : 'synced',
  };
}
export async function readPost(q: QueryFn, postId: string) {
  const p = await requiredRow(q, 'marketing_posts', postId);
  const ds = (
    await q('SELECT * FROM marketing_deliveries WHERE post_id=$1 ORDER BY id', [postId])
  ).rows.map(delivery);
  const conflicts =
    (
      await q(
        "SELECT 1 FROM sync_conflicts WHERE entity_type='marketing_post' AND entity_id=$1 AND status='open' LIMIT 1",
        [postId],
      )
    ).rows.length > 0;
  const pending = (
    await q(
      "SELECT status,count(*)::int AS n FROM sync_outbox WHERE entity_type='marketing_post' AND entity_id=$1 AND status<>'succeeded' GROUP BY status",
      [postId],
    )
  ).rows;
  const externalMappings = (
    await q(
      'SELECT provider,external_id AS "externalId",external_path AS "externalPath" FROM external_mappings WHERE entity_type=\'marketing_post\' AND entity_id=$1',
      [postId],
    )
  ).rows;
  return postView(p, ds, conflicts, pending, externalMappings);
}
export async function enqueuePost(q: QueryFn, postId: string) {
  const p = await readPost(q, postId);
  for (const provider of ['external', 'markdown'])
    await q(
      'INSERT INTO sync_outbox(id,entity_type,entity_id,entity_version,provider,payload) VALUES($1,$2,$3,$4,$5,$6::jsonb) ON CONFLICT(provider,entity_type,entity_id,entity_version) DO NOTHING',
      [randomUUID(), 'marketing_post', postId, p.version, provider, json(p)],
    );
  return { ...p, syncStatus: 'pending' };
}
function projectView(row: Record<string, any>, flags: string[]) {
  return {
    ...row.metadata,
    id: row.id,
    title: row.title,
    description: row.description,
    href: row.href,
    version: row.version,
    updatedAt: iso(row.document_updated_at ?? row.updated_at),
    metadataUpdatedAt: iso(row.updated_at),
    archived: flags.includes('archived'),
    deleted: flags.includes('deleted'),
  };
}
function mainlineTaskView(row: Record<string, any>): MainlineTask {
  return {
    id: row.id,
    taskDate: String(row.task_date).slice(0, 10),
    title: row.title,
    projectTag: row.project_tag,
    scope: row.scope as MainlineScope,
    status: row.status as MainlineStatus,
    sortOrder: Number(row.sort_order),
    version: Number(row.version),
    createdAt: String(iso(row.created_at)),
    updatedAt: String(iso(row.updated_at)),
    deletedAt: row.deleted_at ? String(iso(row.deleted_at)) : null,
  };
}
function checkMainlineStatus(value: unknown): MainlineStatus {
  if (typeof value !== 'string' || !(MAINLINE_STATUSES as readonly string[]).includes(value)) {
    throw new PlatformError(400, 'invalid_status', 'Unknown mainline task status');
  }
  return value as MainlineStatus;
}
function checkMainlineScope(value: unknown): MainlineScope {
  if (typeof value !== 'string' || !(MAINLINE_SCOPES as readonly string[]).includes(value)) {
    throw new PlatformError(400, 'invalid_scope', 'Unknown mainline task scope');
  }
  return value as MainlineScope;
}
async function listMainlineTasks(q: QueryFn, input: Record<string, any>) {
  const params: unknown[] = [];
  const where = input.includeDeleted === true ? ['1=1'] : ['deleted_at IS NULL'];
  let from = input.from ? calendarDate(input.from) : null;
  let to = input.to ? calendarDate(input.to) : null;
  if (input.week) {
    const monday = getWeekMondayStr(calendarDate(input.week));
    from = monday;
    to = shiftDateStr(monday, 6);
  }
  if (input.date) {
    params.push(calendarDate(input.date));
    where.push(`task_date=$${params.length}::date`);
  }
  if (from) {
    params.push(from);
    where.push(`task_date >= $${params.length}::date`);
  }
  if (to) {
    params.push(to);
    where.push(`task_date <= $${params.length}::date`);
  }
  if (input.status) {
    params.push(checkMainlineStatus(input.status));
    where.push(`status=$${params.length}`);
  }
  if (input.scope) {
    params.push(checkMainlineScope(input.scope));
    where.push(`scope=$${params.length}`);
  }
  if (input.projectTag) {
    params.push(String(input.projectTag));
    where.push(`project_tag=$${params.length}`);
  }
  const tz = getWorkspaceTimezone();
  params.push(tz);
  const tzParam = `$${params.length}`;
  const MAINLINE_COLUMNS =
    'm.id,m.task_date::text AS task_date,m.title,m.project_tag,m.scope,m.status,m.sort_order,m.version,m.created_at,m.updated_at,m.deleted_at';
  const rows = (
    await q(
      `SELECT ${MAINLINE_COLUMNS},(SELECT count(*)::int FROM mainline_tasks o WHERE o.task_date < (now() AT TIME ZONE ${tzParam})::date AND o.status <> 'done' AND o.deleted_at IS NULL) AS overdue_count FROM mainline_tasks m WHERE ${where.join(' AND ')} ORDER BY m.task_date ASC,(CASE WHEN m.status='done' THEN 1 ELSE 0 END) ASC,m.sort_order ASC,m.created_at ASC,m.id ASC`,
      params,
    )
  ).rows;
  const overdueCount = rows.length
    ? Number(rows[0].overdue_count ?? 0)
    : Number(
        (
          await q(
            "SELECT count(*)::int AS c FROM mainline_tasks WHERE task_date < (now() AT TIME ZONE $1)::date AND status <> 'done' AND deleted_at IS NULL",
            [tz],
          )
        ).rows[0]?.c ?? 0,
      );
  return { items: rows.map(mainlineTaskView), total: rows.length, overdueCount, from, to };
}
async function createMainlineTask(
  q: QueryFn,
  input: Record<string, any>,
  actor: Actor,
  op: string,
) {
  if (version(input.expectedVersion) !== 0)
    throw new PlatformError(400, 'invalid_version', 'Create requires expectedVersion 0');
  const taskId = input.id ? id(input.id) : randomUUID();
  const taskDate = calendarDate(input.taskDate);
  const title = text(input.title, 'title').trim();
  if (title.length > 500) throw new PlatformError(400, 'invalid_input', 'title too long');
  const status = input.status !== undefined ? checkMainlineStatus(input.status) : 'todo';
  const projectTag =
    input.projectTag !== undefined
      ? text(input.projectTag, 'projectTag', false).trim()
      : extractProjectTag(title);
  const scope =
    input.scope !== undefined
      ? checkMainlineScope(input.scope)
      : inferMainlineScope(projectTag, title);
  const exists = (await q('SELECT id FROM mainline_tasks WHERE id=$1', [taskId])).rows[0];
  if (exists) throw new PlatformError(409, 'already_exists', 'Mainline task already exists');
  let sortOrder: number;
  if (input.sortOrder !== undefined) {
    if (!Number.isInteger(input.sortOrder))
      throw new PlatformError(400, 'invalid_input', 'sortOrder must be an integer');
    sortOrder = Number(input.sortOrder);
  } else {
    const maxRow = (
      await q(
        'SELECT COALESCE(MAX(sort_order),-1)+1 AS next_order FROM mainline_tasks WHERE task_date=$1::date AND deleted_at IS NULL',
        [taskDate],
      )
    ).rows[0];
    sortOrder = Number(maxRow?.next_order ?? 0);
  }
  const inserted = (
    await q(
      `INSERT INTO mainline_tasks(id,task_date,title,project_tag,scope,status,sort_order) VALUES($1,$2::date,$3,$4,$5,$6,$7) RETURNING id,task_date::text AS task_date,title,project_tag,scope,status,sort_order,version,created_at,updated_at,deleted_at`,
      [taskId, taskDate, title, projectTag, scope, status, sortOrder],
    )
  ).rows[0];
  const created = mainlineTaskView(inserted);
  await audit(q, op, actor, 'create_mainline_task', 'mainline_task', taskId, null, created);
  return created;
}
async function updateMainlineTask(
  q: QueryFn,
  input: Record<string, any>,
  actor: Actor,
  op: string,
) {
  const oldRow = (
    await q(
      'SELECT id,task_date::text AS task_date,title,project_tag,scope,status,sort_order,version,created_at,updated_at,deleted_at FROM mainline_tasks WHERE id=$1 FOR UPDATE',
      [id(input.id)],
    )
  ).rows[0];
  if (!oldRow)
    throw new PlatformError(404, 'not_found', 'Mainline task not found', { id: input.id });
  if (oldRow.deleted_at) throw new PlatformError(409, 'deleted', 'Mainline task was deleted');
  expect(oldRow, input.expectedVersion);
  const before = mainlineTaskView(oldRow);
  const taskDate = input.taskDate !== undefined ? calendarDate(input.taskDate) : before.taskDate;
  const title = input.title !== undefined ? text(input.title, 'title').trim() : before.title;
  if (title.length > 500) throw new PlatformError(400, 'invalid_input', 'title too long');
  let projectTag = before.projectTag;
  if (input.projectTag !== undefined) {
    projectTag = text(input.projectTag, 'projectTag', false).trim();
  } else if (input.title !== undefined) {
    const extracted = extractProjectTag(title);
    if (extracted) projectTag = extracted;
  }
  const scope = input.scope !== undefined ? checkMainlineScope(input.scope) : before.scope;
  const status = input.status !== undefined ? checkMainlineStatus(input.status) : before.status;
  let sortOrder = before.sortOrder;
  if (input.sortOrder !== undefined) {
    if (!Number.isInteger(input.sortOrder))
      throw new PlatformError(400, 'invalid_input', 'sortOrder must be an integer');
    sortOrder = Number(input.sortOrder);
  }
  const updated = (
    await q(
      `UPDATE mainline_tasks SET task_date=$2::date,title=$3,project_tag=$4,scope=$5,status=$6,sort_order=$7,version=version+1,updated_at=now() WHERE id=$1 RETURNING id,task_date::text AS task_date,title,project_tag,scope,status,sort_order,version,created_at,updated_at,deleted_at`,
      [oldRow.id, taskDate, title, projectTag, scope, status, sortOrder],
    )
  ).rows[0];
  const after = mainlineTaskView(updated);
  await audit(q, op, actor, 'update_mainline_task', 'mainline_task', oldRow.id, before, after);
  return after;
}
async function deleteMainlineTask(
  q: QueryFn,
  input: Record<string, any>,
  actor: Actor,
  op: string,
) {
  const oldRow = (
    await q(
      'SELECT id,task_date::text AS task_date,title,project_tag,scope,status,sort_order,version,created_at,updated_at,deleted_at FROM mainline_tasks WHERE id=$1 FOR UPDATE',
      [id(input.id)],
    )
  ).rows[0];
  if (!oldRow)
    throw new PlatformError(404, 'not_found', 'Mainline task not found', { id: input.id });
  if (oldRow.deleted_at)
    throw new PlatformError(409, 'deleted', 'Mainline task was already deleted');
  expect(oldRow, input.expectedVersion);
  const before = mainlineTaskView(oldRow);
  const updated = (
    await q(
      `UPDATE mainline_tasks SET deleted_at=now(),version=version+1,updated_at=now() WHERE id=$1 RETURNING id,task_date::text AS task_date,title,project_tag,scope,status,sort_order,version,created_at,updated_at,deleted_at`,
      [oldRow.id],
    )
  ).rows[0];
  const after = mainlineTaskView(updated);
  await audit(q, op, actor, 'delete_mainline_task', 'mainline_task', oldRow.id, before, after);
  return { ...after, deleted: true };
}
async function reorderMainlineTasks(
  q: QueryFn,
  input: Record<string, any>,
  actor: Actor,
  op: string,
) {
  if (!Array.isArray(input.items) || input.items.length === 0 || input.items.length > 100) {
    throw new PlatformError(400, 'invalid_input', 'items must contain 1 to 100 tasks');
  }
  const items: Array<{ id: string; expectedVersion: number; taskDate: string; sortOrder: number }> =
    [];
  const seenIds = new Set<string>();
  for (const raw of input.items) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      throw new PlatformError(400, 'invalid_input', 'Each reorder item must be an object');
    }
    const itemId = id(raw.id);
    if (seenIds.has(itemId)) {
      throw new PlatformError(400, 'invalid_input', `Duplicate task id: ${itemId}`);
    }
    seenIds.add(itemId);
    const expectedVer = version(raw.expectedVersion);
    if (expectedVer < 1) {
      throw new PlatformError(400, 'expected_version_required', 'expectedVersion must be >= 1');
    }
    const taskDate = calendarDate(raw.taskDate);
    if (!Number.isInteger(raw.sortOrder) || Number(raw.sortOrder) < 0) {
      throw new PlatformError(400, 'invalid_input', 'sortOrder must be a non-negative integer');
    }
    items.push({
      id: itemId,
      expectedVersion: expectedVer,
      taskDate,
      sortOrder: Number(raw.sortOrder),
    });
  }
  const sortedIds = [...seenIds].sort();
  const locked = await q(
    'SELECT id,task_date::text AS task_date,title,project_tag,scope,status,sort_order,version,created_at,updated_at,deleted_at FROM mainline_tasks WHERE id = ANY($1::text[]) ORDER BY id ASC FOR UPDATE',
    [sortedIds],
  );
  const rowMap = new Map(locked.rows.map((row) => [String(row.id), row]));
  for (const item of items) {
    const row = rowMap.get(item.id);
    if (!row) throw new PlatformError(404, 'not_found', 'Mainline task not found', { id: item.id });
    if (row.deleted_at)
      throw new PlatformError(409, 'deleted', 'Mainline task was deleted', { id: item.id });
    expect(row, item.expectedVersion);
  }
  const results: MainlineTask[] = [];
  for (const item of items) {
    const row = rowMap.get(item.id)!;
    const before = mainlineTaskView(row);
    if (before.taskDate === item.taskDate && before.sortOrder === item.sortOrder) {
      results.push(before);
      continue;
    }
    const updated = (
      await q(
        'UPDATE mainline_tasks SET task_date=$2::date,sort_order=$3,version=version+1,updated_at=now() WHERE id=$1 RETURNING id,task_date::text AS task_date,title,project_tag,scope,status,sort_order,version,created_at,updated_at,deleted_at',
        [item.id, item.taskDate, item.sortOrder],
      )
    ).rows[0];
    const after = mainlineTaskView(updated);
    await audit(q, op, actor, 'reorder_mainline_tasks', 'mainline_task', item.id, before, after);
    results.push(after);
  }
  return { items: results };
}
async function rolloverOverdueMainlineTasks(
  q: QueryFn,
  input: Record<string, any>,
  actor: Actor,
  op: string,
) {
  const targetDate = input.targetDate
    ? calendarDate(input.targetDate)
    : new Intl.DateTimeFormat('en-CA', {
        timeZone: getWorkspaceTimezone(),
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
  const params: unknown[] = [targetDate];
  const where = ['task_date < $1::date', "status <> 'done'", 'deleted_at IS NULL'];
  if (input.projectTag && input.projectTag !== 'ALL') {
    params.push(String(input.projectTag));
    where.push(`project_tag = $${params.length}`);
  }
  const overdueRows = (
    await q(
      `SELECT id,task_date::text AS task_date,title,project_tag,scope,status,sort_order,version,created_at,updated_at,deleted_at FROM mainline_tasks WHERE ${where.join(' AND ')} ORDER BY task_date ASC, sort_order ASC, created_at ASC, id ASC FOR UPDATE`,
      params,
    )
  ).rows;
  if (!overdueRows.length) return { movedCount: 0, items: [] };
  const baseOrderRow = (
    await q(
      "SELECT COALESCE(MAX(sort_order),-1)+1 AS next_order FROM mainline_tasks WHERE task_date=$1::date AND status<>'done' AND deleted_at IS NULL",
      [targetDate],
    )
  ).rows[0];
  let nextOrder = Number(baseOrderRow?.next_order ?? 0);
  const moved: MainlineTask[] = [];
  for (const row of overdueRows) {
    const before = mainlineTaskView(row);
    const updated = (
      await q(
        'UPDATE mainline_tasks SET task_date=$2::date,sort_order=$3,version=version+1,updated_at=now() WHERE id=$1 RETURNING id,task_date::text AS task_date,title,project_tag,scope,status,sort_order,version,created_at,updated_at,deleted_at',
        [row.id, targetDate, nextOrder++],
      )
    ).rows[0];
    const after = mainlineTaskView(updated);
    await audit(q, op, actor, 'rollover_overdue_tasks', 'mainline_task', row.id, before, after);
    moved.push(after);
  }
  return { movedCount: moved.length, targetDate, items: moved };
}
async function project(q: QueryFn, row: Record<string, any>) {
  const flags = (await q('SELECT flag FROM project_flags WHERE project_id=$1', [row.id])).rows.map(
    (x) => x.flag,
  );
  return projectView(row, flags);
}
function doc(row: Record<string, any>) {
  return {
    ...row.metadata,
    id: row.id,
    projectId: row.project_id,
    title: row.title,
    href: row.href,
    sourcePath: row.source_path,
    bodyHash: row.body_hash,
    version: row.version,
    updatedAt: iso(row.updated_at),
    createdAt: iso(row.created_at),
  };
}
async function listProjects(q: QueryFn, input: Record<string, any>) {
  const { page, pageSize } = pager(input);
  const params: unknown[] = [];
  const where = ['1=1'];
  if (!input.includeDeleted)
    where.push(
      "NOT EXISTS(SELECT 1 FROM project_flags f WHERE f.project_id=p.id AND f.flag='deleted')",
    );
  if (input.archived !== undefined) {
    params.push(Boolean(input.archived));
    where.push(
      `EXISTS(SELECT 1 FROM project_flags f WHERE f.project_id=p.id AND f.flag='archived')=$${params.length}`,
    );
  }
  if (input.q ?? input.query) {
    params.push(`%${String(input.q ?? input.query)}%`);
    where.push(`(p.title ILIKE $${params.length} OR p.description ILIKE $${params.length})`);
  }
  params.push(pageSize, (page - 1) * pageSize);
  const result = await q(
    `SELECT p.*,ARRAY(SELECT f.flag FROM project_flags f WHERE f.project_id=p.id) AS flags,(SELECT max(d.updated_at) FROM documents d WHERE d.project_id=p.id AND d.deleted_at IS NULL) AS document_updated_at,count(*) OVER()::int total FROM projects p WHERE ${where.join(' AND ')} ORDER BY COALESCE((SELECT max(d.updated_at) FROM documents d WHERE d.project_id=p.id AND d.deleted_at IS NULL),p.updated_at) DESC,p.id LIMIT $${params.length - 1} OFFSET $${params.length}`,
    params,
  );
  return {
    items: result.rows.map((row) => projectView(row, Array.isArray(row.flags) ? row.flags : [])),
    total: result.rows[0]?.total ?? 0,
    page,
    pageSize,
  };
}
async function listPosts(q: QueryFn, input: Record<string, any>) {
  const { page, pageSize } = pager(input);
  const params: unknown[] = [];
  const where = input.includeDeleted ? ['1=1'] : ['p.deleted_at IS NULL'];
  for (const [key, column] of [
    ['projectId', 'p.project_id'],
    ['status', 'p.status'],
  ] as const) {
    if (input[key]) {
      params.push(String(input[key]));
      where.push(`${column}=$${params.length}`);
    }
  }
  if (input.q) {
    params.push(`%${String(input.q)}%`);
    where.push(`(p.title ILIKE $${params.length} OR p.body ILIKE $${params.length})`);
  }
  if (input.from) {
    params.push(dateValue(input.from));
    where.push(
      `EXISTS(SELECT 1 FROM marketing_deliveries d WHERE d.post_id=p.id AND d.scheduled_at >= $${params.length})`,
    );
  }
  if (input.to) {
    params.push(dateValue(input.to));
    where.push(
      `EXISTS(SELECT 1 FROM marketing_deliveries d WHERE d.post_id=p.id AND d.scheduled_at < $${params.length})`,
    );
  }
  if (input.platform) {
    params.push(String(input.platform));
    where.push(
      `EXISTS(SELECT 1 FROM marketing_deliveries d WHERE d.post_id=p.id AND d.platform=$${params.length})`,
    );
  }
  params.push(pageSize, (page - 1) * pageSize);
  const rows = (
    await q(
      `SELECT p.*,count(*) OVER()::int total FROM marketing_posts p WHERE ${where.join(' AND ')} ORDER BY COALESCE((SELECT min(scheduled_at) FROM marketing_deliveries d WHERE d.post_id=p.id),p.updated_at),p.id LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    )
  ).rows;
  // One page uses a fixed number of database round trips, including over the local SSH tunnel.
  const ids = rows.map((row) => row.id);
  const deliveriesByPost = new Map<string, ReturnType<typeof delivery>[]>();
  const pendingByPost = new Map<string, Record<string, any>[]>();
  const mappingsByPost = new Map<string, Record<string, any>[]>();
  const conflictedPosts = new Set<string>();
  if (ids.length) {
    const pq: QueryFn = getDbMode() === 'postgres' ? queryDb : q;
    const [delivRes, confRes, outboxRes, mapRes] = await Promise.all([
      pq('SELECT * FROM marketing_deliveries WHERE post_id=ANY($1::text[]) ORDER BY post_id,id', [
        ids,
      ]),
      pq(
        "SELECT DISTINCT entity_id FROM sync_conflicts WHERE entity_type='marketing_post' AND entity_id=ANY($1::text[]) AND status='open'",
        [ids],
      ),
      pq(
        "SELECT entity_id,status FROM sync_outbox WHERE entity_type='marketing_post' AND entity_id=ANY($1::text[]) AND status<>'succeeded' GROUP BY entity_id,status",
        [ids],
      ),
      pq(
        'SELECT entity_id,provider,external_id AS "externalId",external_path AS "externalPath" FROM external_mappings WHERE entity_type=\'marketing_post\' AND entity_id=ANY($1::text[])',
        [ids],
      ),
    ]);
    for (const row of delivRes.rows) {
      const group = deliveriesByPost.get(row.post_id) ?? [];
      group.push(delivery(row));
      deliveriesByPost.set(row.post_id, group);
    }
    for (const row of confRes.rows) conflictedPosts.add(row.entity_id);
    for (const row of outboxRes.rows) {
      const group = pendingByPost.get(row.entity_id) ?? [];
      group.push(row);
      pendingByPost.set(row.entity_id, group);
    }
    for (const row of mapRes.rows) {
      const group = mappingsByPost.get(row.entity_id) ?? [];
      group.push({
        provider: row.provider,
        externalId: row.externalId,
        externalPath: row.externalPath,
      });
      mappingsByPost.set(row.entity_id, group);
    }
  }
  return {
    items: rows.map((row) =>
      postView(
        row,
        deliveriesByPost.get(row.id) ?? [],
        conflictedPosts.has(row.id),
        pendingByPost.get(row.id) ?? [],
        mappingsByPost.get(row.id) ?? [],
      ),
    ),
    total: rows[0]?.total ?? 0,
    page,
    pageSize,
  };
}
export function searchTerms(textValue: string) {
  const clean = textValue.toLocaleLowerCase();
  const terms = new Set<string>();
  for (const match of clean.matchAll(/[\p{Script=Han}]+|[\p{L}\p{N}_-]+/gu)) {
    const chunk = match[0];
    if (/\p{Script=Han}/u.test(chunk)) {
      const chars = Array.from(chunk);
      for (let n = 1; n <= Math.min(3, chars.length); n++)
        for (let i = 0; i <= chars.length - n; i++) terms.add(chars.slice(i, i + n).join(''));
    } else terms.add(chunk.slice(0, 150));
  }
  return [...terms];
}
async function listDocs(q: QueryFn, input: Record<string, any>) {
  const { page, pageSize } = pager(input);
  const params: unknown[] = [];
  const where = [
    'd.deleted_at IS NULL',
    "NOT EXISTS(SELECT 1 FROM trash_items t WHERE t.kind='document' AND t.status<>'restored' AND (t.document_id=d.id OR t.url=d.href))",
    "NOT EXISTS(SELECT 1 FROM trash_items f WHERE f.kind='folder' AND f.status<>'restored' AND f.project_id=d.project_id AND starts_with(d.source_path, 'content/docs/' || f.project_id || '/' || (SELECT string_agg(value,'/' ORDER BY ord) FROM jsonb_array_elements_text(f.folder_path) WITH ORDINALITY AS parts(value,ord)) || '/'))",
  ];
  if (input.home === true)
    where.push("d.metadata->'excludeFromHome' IS DISTINCT FROM 'true'::jsonb");
  if (input.projectId) {
    params.push(String(input.projectId));
    where.push(`d.project_id=$${params.length}`);
  }
  if (input.project) {
    params.push(String(input.project));
    where.push(`(d.metadata->>'project')=$${params.length}`);
  }
  if (input.category === 'markdown')
    where.push("COALESCE(d.metadata->>'format','markdown') IN ('markdown','md','mdx')");
  if (input.category === 'outputs')
    where.push("COALESCE(d.metadata->>'format','markdown') NOT IN ('markdown','md','mdx')");
  if (['7d', '30d'].includes(input.activity)) {
    params.push(input.activity === '7d' ? 7 : 30);
    where.push(`d.updated_at >= now()-make_interval(days=>$${params.length}::int)`);
  }
  if (input.q) {
    const query = String(input.q).trim().toLocaleLowerCase();
    params.push(`%${query.replace(/[\\%_]/g, '\\$&')}%`);
    where.push(
      `(lower(d.title) LIKE $${params.length} ESCAPE '\\' OR lower(d.search_text) LIKE $${params.length} ESCAPE '\\')`,
    );
    const terms = searchTerms(query)
      .filter((t) => Array.from(t).length === Math.min(3, Array.from(query).length))
      .slice(0, 20);
    if (terms.length) {
      params.push(terms);
      where.push(`d.search_terms && $${params.length}::text[]`);
    }
  }
  // Only positive JSON numbers and the JSON boolean true pin documents; strings never enter a numeric cast.
  const fixedOrder =
    "CASE WHEN jsonb_typeof(d.metadata->'fixed')='number' THEN CASE WHEN (d.metadata->>'fixed')::numeric>0 THEN (d.metadata->>'fixed')::numeric END END";
  params.push(pageSize, (page - 1) * pageSize);
  const rows = (
    await q(
      `SELECT d.*,count(*) OVER()::int total FROM documents d WHERE ${where.join(' AND ')} ORDER BY ${fixedOrder} ASC NULLS LAST,CASE WHEN d.metadata->'fixed'='true'::jsonb THEN 0 ELSE 1 END,d.updated_at DESC,d.created_at DESC,d.id LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    )
  ).rows;
  return { items: rows.map(doc), total: rows[0]?.total ?? 0, page, pageSize };
}
function checkPostInput(input: Record<string, any>) {
  if (input.title !== undefined) text(input.title, 'title');
  if (input.body !== undefined) text(input.body, 'body', false);
  if (
    input.status !== undefined &&
    (!statuses.includes(input.status) || input.status === 'published')
  )
    throw new PlatformError(
      400,
      'invalid_status',
      'Published status requires verified record_published_action',
    );
  if (
    input.assetUrls !== undefined &&
    (!Array.isArray(input.assetUrls) ||
      input.assetUrls.some((x: unknown) => typeof x !== 'string' || !/^https:\/\//.test(x)))
  )
    throw new PlatformError(400, 'invalid_assets', 'assetUrls must contain HTTPS URLs');
}
export async function createPost(q: QueryFn, input: Record<string, any>, actor: Actor, op: string) {
  version(input.expectedVersion);
  if (input.expectedVersion !== 0)
    throw new PlatformError(400, 'invalid_version', 'Create requires expectedVersion 0');
  checkPostInput(input);
  const postId = input.id ? id(input.id) : randomUUID();
  const projectId = id(input.projectId, 'projectId');
  text(input.title, 'title');
  const exists = (await q('SELECT id FROM marketing_posts WHERE id=$1', [postId])).rows[0];
  if (exists) throw new PlatformError(409, 'already_exists', 'Post already exists');
  await q(
    `INSERT INTO marketing_posts(id,project_id,title,body,comment_content,language,status,asset_urls,markdown_path,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10::jsonb)`,
    [
      postId,
      projectId,
      input.title,
      input.body ?? '',
      input.commentContent ?? '',
      input.language ?? '',
      input.status ?? 'draft',
      json(input.assetUrls ?? []),
      `content/docs/${projectId}/posts/${postId}.md`,
      json(input.metadata ?? {}),
    ],
  );
  const deliveries = Array.isArray(input.deliveries) ? input.deliveries : [];
  for (let index = 0; index < deliveries.length; index++) {
    const d = deliveries[index];
    const platform = text(d.platform, 'platform');
    const bio = /instagram|tiktok/i.test(platform);
    await q(
      `INSERT INTO marketing_deliveries(id,post_id,platform,account,language,scheduled_at,timezone,status,link_mode,comment_content) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        d.id ? id(d.id) : `${postId}:${index}`,
        postId,
        platform,
        d.account ?? '',
        d.language ?? input.language ?? '',
        dateValue(d.scheduledAt, true),
        d.timezone ?? getWorkspaceTimezone(),
        input.status ?? 'draft',
        bio ? 'bio' : (d.linkMode ?? 'comment'),
        bio ? '' : (d.commentContent ?? input.commentContent ?? ''),
      ],
    );
  }
  const after = await enqueuePost(q, postId);
  await audit(q, op, actor, 'create_marketing_post', 'marketing_post', postId, null, after);
  return after;
}
export async function updatePost(q: QueryFn, input: Record<string, any>, actor: Actor, op: string) {
  const old = await requiredRow(q, 'marketing_posts', input.id, true);
  expect(old, input.expectedVersion);
  checkPostInput(input);
  const before = await readPost(q, old.id);
  let deliveryContentChanged = false;
  if (input.deliveries !== undefined) {
    if (!Array.isArray(input.deliveries) || input.deliveries.length > 50)
      throw new PlatformError(400, 'invalid_deliveries', 'deliveries array required');
    for (const change of input.deliveries) {
      const d = await requiredRow(q, 'marketing_deliveries', change.id, true);
      if (d.post_id !== old.id)
        throw new PlatformError(400, 'invalid_delivery', 'Delivery belongs to a different post');
      expect(d, change.expectedVersion);
      if (change.status === 'published')
        throw new PlatformError(400, 'evidence_required', 'Use record_published_action');
      if (change.status && !statuses.includes(change.status))
        throw new PlatformError(400, 'invalid_status', 'Unknown delivery status');
      if (
        (change.commentContent !== undefined && change.commentContent !== d.comment_content) ||
        (change.linkMode !== undefined && change.linkMode !== d.link_mode)
      )
        deliveryContentChanged = true;
      const bio = /instagram|tiktok/i.test(d.platform);
      if (bio && ((change.linkMode && change.linkMode !== 'bio') || change.commentContent))
        throw new PlatformError(400, 'bio_required', 'Instagram/TikTok use Bio');
      const schedule =
        change.scheduledAt !== undefined ? dateValue(change.scheduledAt, true) : d.scheduled_at;
      const native = change.nativeScheduled ?? d.native_scheduled;
      const sync = change.scheduledAt !== undefined && native ? 'pending' : d.platform_sync_status;
      await q(
        'UPDATE marketing_deliveries SET scheduled_at=$2,status=$3,native_scheduled=$4,platform_sync_status=$5,link_mode=$6,comment_content=$7,version=version+1,updated_at=now() WHERE id=$1',
        [
          d.id,
          schedule,
          change.status ?? d.status,
          native,
          sync,
          bio ? 'bio' : (change.linkMode ?? d.link_mode),
          bio ? '' : (change.commentContent ?? d.comment_content),
        ],
      );
    }
  }
  const contentChanged =
    deliveryContentChanged ||
    (input.body !== undefined && input.body !== old.body) ||
    (input.assetUrls !== undefined && json(input.assetUrls) !== json(old.asset_urls)) ||
    (input.title !== undefined && input.title !== old.title) ||
    (input.commentContent !== undefined && input.commentContent !== old.comment_content);
  const approvalInvalidated =
    contentChanged && ['approved', 'scheduled', 'published'].includes(old.status);
  const nextStatus = approvalInvalidated ? 'pending_review' : (input.status ?? old.status);
  await q(
    `UPDATE marketing_posts SET title=$2,body=$3,comment_content=$4,language=$5,status=$6,asset_urls=$7::jsonb,metadata=$8::jsonb,version=version+1,updated_at=now() WHERE id=$1`,
    [
      old.id,
      input.title ?? old.title,
      input.body ?? old.body,
      input.commentContent ?? old.comment_content,
      input.language ?? old.language,
      nextStatus,
      json(input.assetUrls ?? old.asset_urls),
      json(input.metadata ?? old.metadata),
    ],
  );
  if (approvalInvalidated)
    await q(
      "UPDATE marketing_deliveries SET status=CASE WHEN status IN ('approved','scheduled') THEN 'pending_review' ELSE status END,platform_sync_status=CASE WHEN native_scheduled THEN 'pending' ELSE platform_sync_status END,version=version+1,updated_at=now() WHERE post_id=$1",
      [old.id],
    );
  else if (input.status !== undefined)
    await q(
      "UPDATE marketing_deliveries SET status=$2,version=version+1,updated_at=now() WHERE post_id=$1 AND status<>'published'",
      [old.id, nextStatus],
    );
  const after = await enqueuePost(q, old.id);
  await audit(q, op, actor, 'update_marketing_post', 'marketing_post', old.id, before, after);
  return { ...after, approvalInvalidated };
}
async function reschedule(q: QueryFn, input: Record<string, any>, actor: Actor, op: string) {
  if (!Array.isArray(input.items) || !input.items.length || input.items.length > 100)
    throw new PlatformError(400, 'invalid_batch', 'Select 1–100 posts');
  if (new Set(input.items.map((x: any) => x.id)).size !== input.items.length)
    throw new PlatformError(400, 'invalid_batch', 'Duplicate post IDs');
  if (
    input.date === undefined &&
    (!Number.isInteger(input.shiftDays) || Math.abs(input.shiftDays) > 3650)
  )
    throw new PlatformError(400, 'invalid_shift', 'Provide date or integer shiftDays');
  const targetDate = input.date === undefined ? null : calendarDate(input.date);
  const before: any[] = [];
  const changes: any[] = [];
  // Deterministic row order avoids concurrent batch deadlocks.
  for (const selected of [...input.items].sort((a, b) =>
    String(a.id).localeCompare(String(b.id)),
  )) {
    const p = await requiredRow(q, 'marketing_posts', selected.id, true);
    expect(p, selected.expectedVersion);
    if (p.deleted_at) throw new PlatformError(409, 'deleted', 'Post was deleted');
    const snapshot = await readPost(q, p.id);
    if (snapshot.deliveries.some((d) => d.status === 'published'))
      throw new PlatformError(
        409,
        'already_published',
        'Published deliveries cannot be rescheduled',
        { id: p.id },
      );
    before.push(snapshot);
    for (const d of snapshot.deliveries) {
      if (!d.scheduledAt)
        throw new PlatformError(
          400,
          'missing_schedule',
          'An unscheduled delivery needs an explicit schedule first',
          { id: d.id },
        );
      // PostgreSQL performs date arithmetic in each delivery's source timezone; DST is retained.
      const next = (
        await q(
          'SELECT CASE WHEN $3::text IS NULL THEN (($1::timestamptz AT TIME ZONE $2)+make_interval(days=>$4::int)) AT TIME ZONE $2 ELSE (($3::date)+($1::timestamptz AT TIME ZONE $2)::time) AT TIME ZONE $2 END AS scheduled_at',
          [d.scheduledAt, d.timezone, targetDate, input.shiftDays ?? 0],
        )
      ).rows[0].scheduled_at;
      changes.push({
        postId: p.id,
        deliveryId: d.id,
        before: d.scheduledAt,
        after: iso(next),
        platformSyncStatus: d.nativeScheduled ? 'pending' : d.platformSyncStatus,
      });
    }
  }
  if (input.preview) return { preview: true, changes, items: before };
  for (const c of changes)
    await q(
      'UPDATE marketing_deliveries SET scheduled_at=$2,platform_sync_status=$3,version=version+1,updated_at=now() WHERE id=$1',
      [c.deliveryId, c.after, c.platformSyncStatus],
    );
  const after = [];
  for (const p of before) {
    await q('UPDATE marketing_posts SET version=version+1,updated_at=now() WHERE id=$1', [p.id]);
    const updated = await enqueuePost(q, p.id);
    after.push(updated);
    await audit(q, op, actor, 'reschedule_marketing_posts', 'marketing_post', p.id, p, updated);
  }
  await q(
    'INSERT INTO batch_operations(id,actor_id,action,before_value,after_value) VALUES($1,$2,$3,$4::jsonb,$5::jsonb)',
    [op, actor.id, 'reschedule_marketing_posts', json(before), json(after)],
  );
  return { operationId: op, changes, items: after, undoAvailable: true };
}
async function undo(q: QueryFn, input: Record<string, any>, actor: Actor, op: string) {
  const batch = (
    await q('SELECT * FROM batch_operations WHERE id=$1 FOR UPDATE', [id(input.operationId)])
  ).rows[0];
  if (!batch) throw new PlatformError(404, 'not_found', 'Operation not found');
  if (batch.undone_at) throw new PlatformError(409, 'already_undone', 'Operation already undone');
  const snapshots = batch.before_value as any[];
  const applied = batch.after_value as any[];
  for (const expected of [...applied].sort((a, b) => String(a.id).localeCompare(String(b.id)))) {
    const p = await requiredRow(q, 'marketing_posts', expected.id, true);
    expect(p, expected.version);
    const ds = (await q('SELECT * FROM marketing_deliveries WHERE post_id=$1 FOR UPDATE', [p.id]))
      .rows;
    for (const d of ds) {
      const e = expected.deliveries.find((x: any) => x.id === d.id);
      if (!e || d.version !== e.version)
        throw new PlatformError(409, 'version_conflict', 'Delivery changed after this batch', {
          id: d.id,
        });
    }
  }
  const items = [];
  for (const p of snapshots) {
    for (const d of p.deliveries)
      await q(
        "UPDATE marketing_deliveries SET scheduled_at=$2,platform_sync_status=CASE WHEN native_scheduled THEN 'pending' ELSE $3 END,version=version+1,updated_at=now() WHERE id=$1",
        [d.id, d.scheduledAt, d.platformSyncStatus],
      );
    await q('UPDATE marketing_posts SET version=version+1,updated_at=now() WHERE id=$1', [p.id]);
    const after = await enqueuePost(q, p.id);
    items.push(after);
    await audit(
      q,
      op,
      actor,
      'undo_marketing_reschedule',
      'marketing_post',
      p.id,
      applied.find((x) => x.id === p.id),
      after,
    );
  }
  await q('UPDATE batch_operations SET undone_at=now() WHERE id=$1', [batch.id]);
  return { operationId: op, undoneOperationId: batch.id, items };
}
export async function updateDelivery(
  q: QueryFn,
  input: Record<string, any>,
  actor: Actor,
  op: string,
) {
  const lookup = await requiredRow(q, 'marketing_deliveries', input.id);
  await requiredRow(q, 'marketing_posts', lookup.post_id, true);
  const old = await requiredRow(q, 'marketing_deliveries', input.id, true);
  expect(old, input.expectedVersion);
  if (input.status === 'published')
    throw new PlatformError(400, 'evidence_required', 'Use record_published_action');
  if (input.status !== undefined && !statuses.includes(input.status))
    throw new PlatformError(400, 'invalid_status', 'Unknown status');
  if (input.linkMode !== undefined && !['bio', 'comment', 'none'].includes(input.linkMode))
    throw new PlatformError(400, 'invalid_link_mode', 'Unknown link mode');
  const platform = input.platform !== undefined ? text(input.platform, 'platform') : old.platform;
  const account = input.account !== undefined ? text(input.account, 'account', false) : old.account;
  const language =
    input.language !== undefined ? text(input.language, 'language', false) : old.language;
  const timezone = input.timezone !== undefined ? text(input.timezone, 'timezone') : old.timezone;
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone });
  } catch {
    throw new PlatformError(400, 'invalid_timezone', 'Unknown delivery timezone');
  }
  if (input.nativeScheduled !== undefined && typeof input.nativeScheduled !== 'boolean')
    throw new PlatformError(400, 'invalid_native_schedule', 'nativeScheduled must be boolean');
  const bio = /instagram|tiktok/i.test(platform);
  if (bio && ((input.linkMode && input.linkMode !== 'bio') || input.commentContent))
    throw new PlatformError(
      400,
      'bio_required',
      'Instagram/TikTok use Bio; external comment links are disabled',
    );
  if (input.platformSyncStatus === 'synced' && !input.platformSyncEvidence)
    throw new PlatformError(
      400,
      'evidence_required',
      'Platform schedule synchronization requires evidence',
    );
  if (
    input.platformSyncStatus &&
    !['not_required', 'pending', 'synced', 'failed'].includes(input.platformSyncStatus)
  )
    throw new PlatformError(400, 'invalid_sync_status', 'Unknown platform sync state');
  const contentChanged =
    platform !== old.platform ||
    account !== old.account ||
    language !== old.language ||
    (input.commentContent !== undefined && input.commentContent !== old.comment_content) ||
    (input.linkMode !== undefined && input.linkMode !== old.link_mode);
  const invalidated =
    contentChanged &&
    ['approved', 'scheduled', 'published'].includes(
      (await requiredRow(q, 'marketing_posts', old.post_id)).status,
    );
  const scheduled =
    input.scheduledAt !== undefined ? dateValue(input.scheduledAt, true) : old.scheduled_at;
  const platformState =
    (input.scheduledAt !== undefined || invalidated) && old.native_scheduled
      ? 'pending'
      : (input.platformSyncStatus ?? old.platform_sync_status);
  await q(
    'UPDATE marketing_deliveries SET scheduled_at=$2,status=$3,native_scheduled=$4,platform_sync_status=$5,link_mode=$6,comment_content=$7,metadata=$8::jsonb,platform=$9,account=$10,language=$11,timezone=$12,version=version+1,updated_at=now() WHERE id=$1',
    [
      old.id,
      scheduled,
      invalidated && old.status !== 'published' ? 'pending_review' : (input.status ?? old.status),
      input.nativeScheduled ?? old.native_scheduled,
      platformState,
      bio ? 'bio' : (input.linkMode ?? old.link_mode),
      bio ? '' : (input.commentContent ?? old.comment_content),
      json({
        ...old.metadata,
        ...(input.platformSyncEvidence ? { platformSyncEvidence: input.platformSyncEvidence } : {}),
      }),
      platform,
      account,
      language,
      timezone,
    ],
  );
  await q(
    "UPDATE marketing_posts SET status=CASE WHEN $2 THEN 'pending_review' ELSE status END,version=version+1,updated_at=now() WHERE id=$1",
    [old.post_id, invalidated],
  );
  const after = await enqueuePost(q, old.post_id);
  await audit(
    q,
    op,
    actor,
    'update_delivery',
    'marketing_delivery',
    old.id,
    delivery(old),
    after.deliveries.find((d) => d.id === old.id),
  );
  return after;
}
async function queryMetrics(q: QueryFn, input: Record<string, any>) {
  const params: unknown[] = [];
  const where = ['1=1'];
  for (const [key, column] of [
    ['projectId', 's.project_id'],
    ['source', 's.source'],
    ['metric', 's.metric'],
    ['timezone', 's.timezone'],
  ] as const)
    if (input[key]) {
      params.push(String(input[key]));
      where.push(`${column}=$${params.length}`);
    }
  if (input.from) {
    params.push(calendarDate(input.from));
    where.push(`p.date >= $${params.length}::date`);
  }
  if (input.to) {
    params.push(calendarDate(input.to));
    where.push(`p.date <= $${params.length}::date`);
  }
  const rows = (
    await q(
      `SELECT s.id AS series_id,s.project_id,s.source,s.metric,s.timezone,s.unit,p.date::text,p.value,p.missing_reason,p.run_id,p.archive_ref,p.version FROM metric_series s JOIN metric_points p ON p.series_id=s.id WHERE ${where.join(' AND ')} ORDER BY p.date,s.metric LIMIT 20000`,
      params,
    )
  ).rows;
  return {
    items: rows.map((r) => ({
      seriesId: r.series_id,
      projectId: r.project_id,
      source: r.source,
      metric: r.metric,
      timezone: r.timezone,
      unit: r.unit,
      date: r.date,
      value: r.value,
      missingReason: r.missing_reason,
      runId: r.run_id,
      archiveRef: r.archive_ref,
      version: r.version,
    })),
    coverageRule: 0.8,
  };
}
async function ingest(q: QueryFn, input: Record<string, any>, actor: Actor, op: string) {
  const projectId = id(input.projectId, 'projectId');
  const source = text(input.source, 'source');
  const timezone = text(input.timezone, 'timezone');
  try {
    new Intl.DateTimeFormat('en', { timeZone: timezone });
  } catch {
    throw new PlatformError(400, 'invalid_timezone', 'Unknown timezone');
  }
  const runId = input.runId ? id(input.runId) : randomUUID();
  const archiveRef = text(input.archiveRef, 'archiveRef');
  if (!Array.isArray(input.points) || input.points.length > 100000)
    throw new PlatformError(400, 'invalid_points', 'points array required (max 100000)');
  await q(
    'INSERT INTO ingestion_runs(id,project_id,source,status,timezone,archive_ref,parameters,completed_at) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,now())',
    [runId, projectId, source, 'completed', timezone, archiveRef, json(input.parameters ?? {})],
  );
  for (const point of input.points) {
    const metric = text(point.metric, 'metric');
    const day = calendarDate(point.date);
    if (point.value !== null && (typeof point.value !== 'number' || !Number.isFinite(point.value)))
      throw new PlatformError(400, 'invalid_metric', 'Values must be finite numbers or null');
    const seriesId = stableHash({ projectId, source, metric, timezone });
    await q(
      'INSERT INTO metric_series(id,project_id,source,metric,timezone,unit) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',
      [seriesId, projectId, source, metric, timezone, point.unit ?? null],
    );
    // Lock the logical point even before its first row exists. Row locks alone
    // cannot serialize two concurrent first inserts for the same series/day.
    await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
      `metric-point:${seriesId}:${day}`,
    ]);
    const old = (
      await q('SELECT * FROM metric_points WHERE series_id=$1 AND date=$2 FOR UPDATE', [
        seriesId,
        day,
      ])
    ).rows[0];
    if (old) {
      expect({ ...old, id: `${metric}:${day}` }, point.expectedVersion);
      if (!input.correctionReason)
        throw new PlatformError(
          400,
          'correction_reason_required',
          'Existing metric correction requires correctionReason',
        );
    } else if (point.expectedVersion !== undefined && point.expectedVersion !== 0)
      throw new PlatformError(409, 'version_conflict', 'Point does not exist');
    await q(
      'INSERT INTO metric_points(series_id,date,value,missing_reason,run_id,archive_ref) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(series_id,date) DO UPDATE SET value=EXCLUDED.value,missing_reason=EXCLUDED.missing_reason,run_id=EXCLUDED.run_id,archive_ref=EXCLUDED.archive_ref,version=metric_points.version+1,updated_at=now()',
      [
        seriesId,
        day,
        point.value,
        point.value === null ? (point.missingReason ?? 'not_collected') : null,
        runId,
        archiveRef,
      ],
    );
    await audit(q, op, actor, 'ingest_metrics', 'metric_point', `${seriesId}:${day}`, old ?? null, {
      ...point,
      runId,
      archiveRef,
      correctionReason: input.correctionReason ?? null,
    });
  }
  return { runId, imported: input.points.length, source, timezone, archiveRef };
}
let homeCache: { at: number; docsMtime: number; value: any } | null = null;
let writeGeneration = 0;
export function getWriteGeneration() {
  return writeGeneration;
}
function readDocsRegistryMtime() {
  try {
    return fsSync.statSync(
      path.join(path.resolve(/* turbopackIgnore: true */ process.cwd()), 'src/data/documents.json'),
    ).mtimeMs;
  } catch {
    return 0;
  }
}
export function invalidateHomeCache() {
  homeCache = null;
  writeGeneration++;
}
export async function service(
  action: string,
  input: Record<string, any> = {},
  actor: Actor = internalReader,
): Promise<any> {
  if (
    [
      'get_sync_status',
      'reconcile_sync',
      'sync_pull',
      'sync_claim',
      'sync_ack',
      'sync_heartbeat',
    ].includes(action)
  ) {
    if (action !== 'get_sync_status') {
      homeCache = null;
      writeGeneration++;
    }
    const { syncService } = await import('./sync');
    return syncService(action, input, actor);
  }
  const writes: Record<string, string> = {
    update_project: 'projects:write',
    set_project_archived: 'projects:write',
    project_state: 'projects:write',
    create_marketing_post: 'marketing:write',
    update_marketing_post: 'marketing:write',
    reschedule_marketing_posts: 'marketing:write',
    undo_marketing_reschedule: 'marketing:write',
    update_delivery: 'marketing:write',
    record_published_action: 'marketing:write',
    ingest_metrics: 'metrics:write',
    import_metric_bundle: 'metrics:write',
    trash: 'projects:write',
    create_mainline_task: 'projects:write',
    update_mainline_task: 'projects:write',
    delete_mainline_task: 'projects:write',
    reorder_mainline_tasks: 'projects:write',
    rollover_overdue_tasks: 'projects:write',
    index_document: 'projects:write',
  };
  if (action === 'reschedule_marketing_posts' && input.preview) {
    requireScope(actor, 'marketing:write');
    return withTransaction((q) => reschedule(q, input, actor, randomUUID()));
  }
  if (action === 'index_document') {
    requireScope(actor, 'projects:write');
    homeCache = null;
    writeGeneration++;
    return withTransaction(async (q) => {
      await q('SELECT pg_advisory_xact_lock(73629419)');
      const root = path.resolve(/* turbopackIgnore: true */ process.cwd());
      const docsPath = path.join(root, 'src/data/documents.json');
      const entries = JSON.parse(fsSync.readFileSync(docsPath, 'utf8')) as Record<string, any>[];
      const { indexDocument } = await import('./seed');
      if (input.docId) {
        const target = entries.find((e) => String(e.id) === String(input.docId));
        if (!target)
          throw new PlatformError(
            404,
            'document_not_found',
            `Document ${input.docId} not found in documents.json`,
          );
        const changed = await indexDocument(q, root, target);
        return { id: target.id, indexed: true, changed };
      }
      let changed = 0;
      for (const entry of entries) if (await indexDocument(q, root, entry)) changed++;
      return { indexed: entries.length, changed };
    });
  }
  if (writes[action]) {
    homeCache = null;
    writeGeneration++;
    return mutate(action, input, actor, writes[action], async (q, op) => {
      if (action === 'create_mainline_task') return createMainlineTask(q, input, actor, op);
      if (action === 'update_mainline_task') return updateMainlineTask(q, input, actor, op);
      if (action === 'delete_mainline_task') return deleteMainlineTask(q, input, actor, op);
      if (action === 'reorder_mainline_tasks') return reorderMainlineTasks(q, input, actor, op);
      if (action === 'rollover_overdue_tasks')
        return rolloverOverdueMainlineTasks(q, input, actor, op);
      if (action === 'create_marketing_post') return createPost(q, input, actor, op);
      if (action === 'update_marketing_post') return updatePost(q, input, actor, op);
      if (action === 'reschedule_marketing_posts') return reschedule(q, input, actor, op);
      if (action === 'undo_marketing_reschedule') return undo(q, input, actor, op);
      if (action === 'update_delivery') return updateDelivery(q, input, actor, op);
      if (action === 'ingest_metrics') return ingest(q, input, actor, op);
      if (action === 'import_metric_bundle') {
        const projectId = id(input.projectId, 'projectId');
        const bundleKey = id(input.bundleKey, 'bundleKey');
        if (
          ![
            'oa-daily',
            'oa-breakdowns',
            'gsc-daily',
            'gsc-top',
            'product-daily',
            'feedback',
            'events-health',
            'funnel',
            'manifest',
            'oa-sessions',
            'gsc-watch',
          ].includes(bundleKey)
        )
          throw new PlatformError(
            400,
            'invalid_bundle',
            'Only canonical metric bundles are accepted',
          );
        if (!input.payload || typeof input.payload !== 'object' || Array.isArray(input.payload))
          throw new PlatformError(400, 'invalid_bundle', 'Canonical payload object is required');
        const expectedVersion = version(input.expectedVersion);
        const archiveRef = text(input.archiveRef, 'archiveRef');
        const { importMetricBundle } = await import('./seed');
        const changed = await importMetricBundle(
          q,
          projectId,
          bundleKey,
          input.payload,
          archiveRef,
          input.manifest ?? {},
          {
            actorId: actor.id,
            expectedVersion,
            correctionReason: input.correctionReason ?? 'collector_canonical_snapshot',
          },
        );
        const current = (
          await q(
            'SELECT version,body_hash,updated_at FROM metric_bundles WHERE project_id=$1 AND bundle_key=$2',
            [projectId, bundleKey],
          )
        ).rows[0];
        return {
          projectId,
          bundleKey,
          changed,
          version: current.version,
          bodyHash: current.body_hash,
          updatedAt: iso(current.updated_at),
        };
      }
      if (action === 'trash') {
        await q('SELECT pg_advisory_xact_lock(73629418)');
        const kind = input.kind === 'folder' ? 'folder' : 'document';
        const targetId =
          input.id ??
          (kind === 'document'
            ? documentTrashId(text(input.url, 'url'))
            : folderTrashId(id(input.projectId), input.folderPath ?? []));
        const before = (await q('SELECT * FROM trash_items WHERE id=$1 FOR UPDATE', [targetId]))
          .rows[0];
        if (before) expect(before, input.expectedVersion);
        else if (version(input.expectedVersion) !== 0)
          throw new PlatformError(409, 'version_conflict', 'Trash item does not exist');
        if (input.action === 'delete' || input.action === 'archive') {
          if (
            !['document', 'folder'].includes(input.kind) ||
            !Array.isArray(input.folderPath) ||
            input.folderPath.some((x: unknown) => typeof x !== 'string') ||
            (kind === 'folder' && !input.folderPath.length)
          )
            throw new PlatformError(
              400,
              'invalid_trash_item',
              'Valid kind and folder path are required',
            );
          await q(
            `INSERT INTO trash_items(id,kind,status,title,project_id,project_title,folder_path,url,document_id,deleted_at) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,$8,$9,now()) ON CONFLICT(id) DO UPDATE SET status=EXCLUDED.status,title=EXCLUDED.title,folder_path=EXCLUDED.folder_path,deleted_at=now(),purged_at=NULL,version=trash_items.version+1`,
            [
              targetId,
              kind,
              input.action === 'archive' ? 'archived' : 'trashed',
              text(input.title, 'title'),
              id(input.projectId),
              input.projectTitle ?? input.projectId,
              json(input.folderPath),
              kind === 'document' ? text(input.url, 'url') : null,
              input.documentId ?? null,
            ],
          );
        } else if (input.action === 'restore' || input.action === 'purge') {
          if (!before || !['trashed', 'archived'].includes(before.status))
            throw new PlatformError(
              409,
              'not_restorable',
              'This entry cannot be restored or purged',
            );
          if (input.action === 'purge')
            await q(
              "UPDATE trash_items SET status='purged',purged_at=now(),version=version+1 WHERE id=$1",
              [targetId],
            );
          else {
            const item: TrashItem = {
              id: before.id,
              kind: before.kind,
              status: before.status,
              title: before.title,
              projectId: before.project_id,
              projectTitle: before.project_title,
              folderPath: before.folder_path,
              url: before.url,
              deletedAt: String(iso(before.deleted_at)),
            };
            const key = trashItemKey(item);
            const parentPath =
              item.kind === 'document' ? item.folderPath : item.folderPath.slice(0, -1);
            await q("UPDATE trash_items SET status='restored',version=version+1 WHERE id=$1", [
              targetId,
            ]);
            await q('DELETE FROM trash_relocations WHERE kind=$1 AND project_id=$2 AND key=$3', [
              item.kind,
              item.projectId,
              key,
            ]);
            let parentExists = parentPath.length === 0;
            if (parentPath.length) {
              const pathFragment = `/${parentPath.join('/')}/`;
              const documentRows = (
                await q(
                  'SELECT source_path FROM documents WHERE project_id=$1 AND deleted_at IS NULL',
                  [item.projectId],
                )
              ).rows;
              parentExists = documentRows.some((r) => {
                try {
                  return decodeURIComponent(r.source_path).includes(pathFragment);
                } catch {
                  return String(r.source_path).includes(pathFragment);
                }
              });
              const hiddenFolders = (
                await q(
                  "SELECT folder_path FROM trash_items WHERE kind='folder' AND project_id=$1 AND status<>'restored'",
                  [item.projectId],
                )
              ).rows;
              if (
                hiddenFolders.some(
                  (r) =>
                    (r.folder_path as string[]).length <= parentPath.length &&
                    (r.folder_path as string[]).every((part, index) => parentPath[index] === part),
                )
              )
                parentExists = false;
            }
            if (parentPath.length && !parentExists)
              await q(
                'INSERT INTO trash_relocations(kind,key,project_id,original_folder_path,restored_at) VALUES($1,$2,$3,$4::jsonb,now())',
                [item.kind, key, item.projectId, json(parentPath)],
              );
          }
        } else throw new PlatformError(400, 'invalid_trash_action', 'Unknown trash action');
        const after =
          (await q('SELECT * FROM trash_items WHERE id=$1', [targetId])).rows[0] ?? null;
        await audit(
          q,
          op,
          actor,
          `trash_${input.action}`,
          'trash_item',
          targetId,
          before ?? null,
          after,
        );
        return { record: await readTrashWithQuery(q), version: after?.version ?? 0 };
      }
      if (action === 'record_published_action') {
        const expected = version(input.expectedVersion),
          reconfirm = expected > 0;
        if (reconfirm && (!input.id || !input.deliveryId))
          throw new PlatformError(
            400,
            'invalid_reconfirmation',
            'Reconfirmation requires an existing action and delivery ID',
          );
        const url = text(input.publishedUrl ?? input.url, 'publishedUrl');
        if (!/^https:\/\//.test(url))
          throw new PlatformError(
            400,
            'evidence_required',
            'A public HTTPS publication URL is required',
          );
        if (
          !input.evidence ||
          typeof input.evidence !== 'object' ||
          typeof input.evidence.source !== 'string' ||
          !input.evidence.source.trim() ||
          !input.evidence.verifiedAt
        )
          throw new PlatformError(
            400,
            'evidence_required',
            'Evidence source and verifiedAt required',
          );
        const verifiedAt = dateValue(input.evidence.verifiedAt)!;
        const actionId = input.id ? id(input.id) : randomUUID(),
          projectId = id(input.projectId, 'projectId'),
          date = calendarDate(input.date),
          timezone = input.timezone ?? getWorkspaceTimezone(),
          channel = text(input.channel, 'channel'),
          title = text(input.title, 'title');
        let d, p;
        // Keep the same post -> delivery -> action lock order for create and reconfirm.
        if (input.deliveryId) {
          d = await requiredRow(q, 'marketing_deliveries', input.deliveryId);
          p = await requiredRow(q, 'marketing_posts', d.post_id, true);
          d = await requiredRow(q, 'marketing_deliveries', input.deliveryId, true);
          expect(d, input.expectedDeliveryVersion);
          if (p.project_id !== projectId)
            throw new PlatformError(
              400,
              'publication_mismatch',
              'Delivery belongs to a different project',
            );
        }
        let before = null;
        if (reconfirm) {
          const old = (
            await q(
              'SELECT *,action_date::text AS action_date FROM marketing_actions WHERE id=$1 FOR UPDATE',
              [actionId],
            )
          ).rows[0];
          if (!old) throw new PlatformError(404, 'not_found', 'Published action not found');
          expect(old, expected);
          if (!old.evidence_verified || old.status !== 'published')
            throw new PlatformError(
              400,
              'evidence_required',
              'Only an already verified published action can be reconfirmed',
            );
          if (
            old.project_id !== projectId ||
            old.delivery_id !== d!.id ||
            old.published_url !== url ||
            old.action_date !== date ||
            old.timezone !== timezone ||
            old.channel !== channel ||
            old.title !== title ||
            (d!.published_url && d!.published_url !== url) ||
            p!.deleted_at
          )
            throw new PlatformError(
              409,
              'publication_mismatch',
              'Reconfirmation must match the existing action and delivery',
            );
          const previousVerification = Date.parse(String(old.evidence?.verifiedAt ?? '')),
            verification = Date.parse(verifiedAt),
            now = Date.now();
          if (
            !Number.isFinite(previousVerification) ||
            verification <= previousVerification ||
            verification > now + 5 * 60_000 ||
            verification < now - 24 * 60 * 60_000
          )
            throw new PlatformError(
              400,
              'fresh_evidence_required',
              'Reconfirmation needs newer publication evidence verified within the last 24 hours',
            );
          before = {
            ...old,
            delivery: delivery(d!),
            postStatus: p!.status,
            postVersion: p!.version,
          };
          await q('UPDATE marketing_actions SET evidence=$2::jsonb,version=version+1 WHERE id=$1', [
            actionId,
            json(input.evidence),
          ]);
        } else
          await q(
            `INSERT INTO marketing_actions(id,project_id,delivery_id,action_date,timezone,channel,title,published_url,evidence,metadata,status,evidence_verified) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb,$10::jsonb,'published',true)`,
            [
              actionId,
              projectId,
              d?.id ?? null,
              date,
              timezone,
              channel,
              title,
              url,
              json(input.evidence),
              json(input.metadata ?? {}),
            ],
          );
        if (d) {
          await q(
            "UPDATE marketing_deliveries SET status='published',published_url=$2,version=version+1,updated_at=now() WHERE id=$1",
            [d.id, url],
          );
          await q(
            "UPDATE marketing_posts SET status=CASE WHEN NOT EXISTS(SELECT 1 FROM marketing_deliveries WHERE post_id=$1 AND status<>'published') THEN 'published' ELSE status END,version=version+1,updated_at=now() WHERE id=$1",
            [d.post_id],
          );
          await enqueuePost(q, d.post_id);
        }
        const after = {
          ...input,
          id: actionId,
          version: reconfirm ? expected + 1 : 1,
          href: '/dashboard',
        };
        await audit(
          q,
          op,
          actor,
          reconfirm ? 'reconfirm_published_action' : action,
          'marketing_action',
          actionId,
          before,
          after,
        );
        return after;
      }
      const old = await requiredRow(q, 'projects', input.id ?? input.projectId, true);
      expect(old, input.expectedVersion);
      const before = await project(q, old);
      if (action === 'update_project')
        await q(
          'UPDATE projects SET title=$2,description=$3,metadata=$4::jsonb,version=version+1,updated_at=now() WHERE id=$1',
          [
            old.id,
            input.title !== undefined ? text(input.title, 'title') : old.title,
            input.description ?? old.description,
            json({ ...old.metadata, ...(input.metadata ?? {}) }),
          ],
        );
      else {
        const flag = action === 'set_project_archived' ? 'archived' : input.kind;
        if (
          !['archived', 'deleted'].includes(flag) ||
          typeof (input.value ?? input.archived) !== 'boolean'
        )
          throw new PlatformError(400, 'invalid_flag', 'Valid flag and boolean value required');
        if (input.value ?? input.archived)
          await q(
            'INSERT INTO project_flags(project_id,flag) VALUES($1,$2) ON CONFLICT DO NOTHING',
            [old.id, flag],
          );
        else await q('DELETE FROM project_flags WHERE project_id=$1 AND flag=$2', [old.id, flag]);
        await q('UPDATE projects SET version=version+1,updated_at=now() WHERE id=$1', [old.id]);
      }
      const after = await project(q, await requiredRow(q, 'projects', old.id));
      await audit(q, op, actor, action, 'project', old.id, before, after);
      return after;
    });
  }
  requireScope(actor, 'read');
  if (action === 'get_home') {
    const docsMtime = readDocsRegistryMtime();
    if (homeCache && Date.now() - homeCache.at < 4000 && homeCache.docsMtime === docsMtime)
      return homeCache.value;
    const pq: QueryFn = queryDb;
    const [projRes, docRes, sumRes] = await Promise.all([
      listProjects(pq, { pageSize: 200 }),
      listDocs(pq, { pageSize: 12, home: true }),
      pq(
        `SELECT (SELECT count(*)::int FROM marketing_posts WHERE status='pending_review' AND deleted_at IS NULL) AS pending_review, (SELECT count(*)::int FROM mainline_tasks WHERE task_date=(now() AT TIME ZONE $1)::date AND status<>'done' AND deleted_at IS NULL) AS today_todo, (SELECT count(*)::int FROM mainline_tasks WHERE task_date=(now() AT TIME ZONE $1)::date AND status='done' AND deleted_at IS NULL) AS today_done, (SELECT count(*)::int FROM marketing_deliveries d JOIN marketing_posts p ON p.id=d.post_id WHERE p.deleted_at IS NULL AND d.status NOT IN ('cancelled','failed') AND (d.scheduled_at AT TIME ZONE $1)::date=(now() AT TIME ZONE $1)::date) AS today_deliveries, (SELECT count(*)::int FROM (SELECT entity_id FROM sync_conflicts WHERE status='open' UNION SELECT entity_id FROM sync_outbox WHERE status IN ('failed','conflict')) sync_errors) AS sync_errors, COALESCE((SELECT jsonb_agg(row_to_json(c)) FROM (SELECT action,entity_type,entity_id,created_at FROM change_events ORDER BY created_at DESC LIMIT 5) c),'[]'::jsonb) AS recent_changes`,
        [getWorkspaceTimezone()],
      ),
    ]);
    const s = sumRes.rows[0] ?? {};
    const value = {
      projects: projRes.items.filter((p) => p.homeVisible !== false),
      documents: docRes.items,
      summary: {
        pendingReview: Number(s.pending_review ?? 0),
        todayTodo: Number(s.today_todo ?? 0),
        todayDone: Number(s.today_done ?? 0),
        todayDeliveries: Number(s.today_deliveries ?? 0),
        syncErrors: Number(s.sync_errors ?? 0),
        recentChanges: Array.isArray(s.recent_changes) ? s.recent_changes : [],
      },
    };
    homeCache = { at: Date.now(), docsMtime, value };
    return value;
  }
  if (action === 'query_dashboard') {
    const pq: QueryFn = queryDb;
    const params = input.projectId ? [input.projectId] : [];
    const filter = input.projectId ? ' WHERE project_id=$1' : '';
    const pointFilter = input.projectId ? ' WHERE s.project_id=$1' : '';
    const [bundlesRes, factsRes, actionsRes, manifestRes, runsRes] = await Promise.all([
      pq(`SELECT * FROM metric_bundles${filter}`, params),
      pq(
        `SELECT s.project_id,s.source,s.metric,s.timezone,p.date::text,p.value,p.missing_reason,p.archive_ref,p.updated_at FROM metric_series s JOIN metric_points p ON p.series_id=s.id${pointFilter} ORDER BY p.updated_at,p.date,s.metric`,
        params,
      ),
      pq(
        `SELECT *,action_date::text AS date_value FROM marketing_actions${filter} ORDER BY action_date`,
        params,
      ),
      pq("SELECT payload FROM metric_bundles WHERE project_id='_global' AND bundle_key='manifest'"),
      pq(`SELECT * FROM ingestion_runs${filter} ORDER BY started_at DESC LIMIT 100`, params),
    ]);
    const bundles: Record<string, Record<string, any>> = {};
    for (const r of bundlesRes.rows) {
      (bundles[r.project_id] ??= {})[r.bundle_key] = r.payload;
    }
    const unmappedSeries = new Set<string>();
    for (const point of factsRes.rows) {
      let bundleKey: string | undefined;
      let field = point.metric;
      const match = /^(oa-daily|gsc-daily|product-daily)\.(.+)$/.exec(point.metric);
      if (match) {
        bundleKey = match[1];
        field = match[2];
      } else if (/openanalytics|open.analytics|^oa$/i.test(point.source)) bundleKey = 'oa-daily';
      else if (/gsc|search.console/i.test(point.source)) bundleKey = 'gsc-daily';
      else if (/product|stripe|business/i.test(point.source)) bundleKey = 'product-daily';
      if (!bundleKey) {
        unmappedSeries.add(`${point.project_id}:${point.source}:${point.timezone}`);
        continue;
      }
      const projectBundles = (bundles[point.project_id] ??= {});
      const bundle = (projectBundles[bundleKey] ??= {
        source: point.source,
        timezone: point.timezone,
        rows: [],
      });
      const bundleTimezone = String(
        bundle.timezone ?? (bundleKey === 'gsc-daily' ? 'America/Los_Angeles' : 'UTC'),
      );
      const zoneAlias = (v: string) =>
        v === 'Pacific Time' || v === 'Pacific Time (PT)' || v === 'PT' ? 'America/Los_Angeles' : v;
      if (zoneAlias(bundleTimezone) !== zoneAlias(point.timezone)) {
        unmappedSeries.add(`${point.project_id}:${point.source}:${point.timezone}`);
        continue;
      }
      if (!Array.isArray(bundle.rows)) bundle.rows = [];
      let row = bundle.rows.find((r: any) => r.date === point.date);
      if (!row) {
        row = { date: point.date };
        bundle.rows.push(row);
      }
      row[field] = point.value;
    }
    for (const projectBundles of Object.values(bundles))
      for (const bundle of Object.values(projectBundles))
        if (Array.isArray(bundle?.rows))
          bundle.rows.sort((a: any, b: any) => String(a.date).localeCompare(String(b.date)));
    const actions: Record<string, unknown[]> = {};
    for (const r of actionsRes.rows) {
      (actions[r.project_id] ??= []).push({
        ...r.metadata,
        id: r.id,
        date: r.date_value,
        title: r.title,
        channel: r.channel,
        url: r.published_url,
        status: r.status ?? r.metadata.status ?? 'published',
        evidenceVerified: r.evidence_verified,
        source: r.metadata.source ?? r.evidence,
        recordedAt: iso(r.recorded_at),
      });
    }
    const manifest = manifestRes.rows[0]?.payload ?? {};
    return { bundles, actions, manifest, unmappedSeries: [...unmappedSeries], runs: runsRes.rows };
  }
  return withDb(async (q) => {
    if (action === 'get_metric_bundle') {
      const r = (
        await q(
          'SELECT version,body_hash,updated_at FROM metric_bundles WHERE project_id=$1 AND bundle_key=$2',
          [id(input.projectId), id(input.bundleKey)],
        )
      ).rows[0];
      return {
        version: r?.version ?? 0,
        bodyHash: r?.body_hash ?? null,
        updatedAt: iso(r?.updated_at) ?? null,
      };
    }
    if (action === 'get_trash') {
      const versions = Object.fromEntries(
        (await q('SELECT id,version FROM trash_items')).rows.map((r) => [r.id, r.version]),
      );
      return { record: await readTrashWithQuery(q), versions };
    }
    if (action === 'list_projects') return listProjects(q, input);
    if (action === 'get_project')
      return project(q, await requiredRow(q, 'projects', input.id ?? input.projectId));
    if (action === 'list_marketing_posts') {
      if (input.includeDeleted) requireScope(actor, 'sync:write');
      return listPosts(q, input);
    }
    if (action === 'get_marketing_post') return readPost(q, input.id);
    if (action === 'list_documents' || action === 'search_documents')
      return listDocs(q, { ...input, q: input.q ?? input.query });
    if (action === 'query_metrics') return queryMetrics(q, input);
    if (action === 'get_sync_status') {
      const where = input.id ? ' WHERE entity_id=$1' : '';
      const params = input.id ? [input.id] : [];
      return {
        outbox: (
          await q(`SELECT * FROM sync_outbox${where} ORDER BY created_at DESC LIMIT 200`, params)
        ).rows,
        conflicts: (
          await q(`SELECT * FROM sync_conflicts${where} ORDER BY created_at DESC LIMIT 200`, params)
        ).rows,
      };
    }
    if (action === 'list_mainline_tasks') return listMainlineTasks(q, input);
    throw new PlatformError(400, 'unknown_action', `Unknown action: ${action}`);
  });
}
