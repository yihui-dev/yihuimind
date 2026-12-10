import { randomUUID } from 'node:crypto';
import { withDb, type QueryFn } from '../db';
import {
  PlatformError,
  requireScope,
  stableHash,
  readPost,
  enqueuePost,
  mutate,
  audit,
  updatePost,
  updateDelivery,
  createPost,
  type Actor,
} from './service';

type Fields = Record<string, any>;
const managed = [
  'projectId',
  'title',
  'body',
  'commentContent',
  'language',
  'status',
  'assetUrls',
  'deletedAt',
] as const;
const deliveryFields = [
  'scheduledAt',
  'timezone',
  'status',
  'nativeScheduled',
  'linkMode',
  'commentContent',
  'account',
  'language',
  'platform',
] as const;
export function canonicalPost(post: Fields): Fields {
  const out: Fields = {};
  for (const key of managed) if (post[key] !== undefined) out[key] = post[key];
  if (post.body === undefined && post.bodyContent !== undefined) out.body = post.bodyContent;
  if (Array.isArray(post.deliveries))
    for (const delivery of post.deliveries)
      for (const key of deliveryFields)
        if (delivery[key] !== undefined) out[`delivery:${delivery.id}:${key}`] = delivery[key];
  return out;
}
export function threeWayMerge(baseline: Fields, local: Fields, external: Fields) {
  const merged = { ...local };
  const conflicts: Fields[] = [];
  for (const field of Object.keys(external)) {
    const base = baseline[field] ?? null,
      l = local[field] ?? null,
      e = external[field] ?? null;
    const localChanged = stableHash(l) !== stableHash(base),
      externalChanged = stableHash(e) !== stableHash(base);
    if (localChanged && externalChanged && stableHash(l) !== stableHash(e))
      conflicts.push({ field, baseline: base, localValue: l, externalValue: e });
    else if (externalChanged) merged[field] = e;
  }
  return { merged, conflicts };
}
function hashes(fields: Fields) {
  return Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, stableHash(v)]));
}
export function completeSnapshot(pages: any[]): boolean {
  if (!Array.isArray(pages) || !pages.length) return false;
  const seen = new Set<string>();
  let cursor: string | null = null;
  for (let i = 0; i < pages.length; i++) {
    const page = pages[i];
    if (page.ok !== true || !Array.isArray(page.records) || (page.pageToken ?? null) !== cursor)
      return false;
    for (const record of page.records) {
      if (typeof record.externalId !== 'string' || seen.has(record.externalId)) return false;
      seen.add(record.externalId);
    }
    if (i < pages.length - 1) {
      if (page.hasMore !== true || typeof page.nextPageToken !== 'string' || !page.nextPageToken)
        return false;
      cursor = page.nextPageToken;
    } else if (page.hasMore !== false || page.nextPageToken != null) return false;
  }
  return true;
}
// Built-in sync providers: 'markdown' (local files) and 'external' (generic external board/table adapter, e.g. Notion, Airtable, Feishu).
function provider(input: Fields) {
  if (!['external', 'markdown'].includes(input.provider))
    throw new PlatformError(400, 'invalid_provider', 'Unknown synchronization provider');
  return input.provider as string;
}
async function mapping(q: QueryFn, p: string, entityId: string) {
  return (
    await q(
      "SELECT * FROM external_mappings WHERE provider=$1 AND entity_type='marketing_post' AND entity_id=$2 FOR UPDATE",
      [p, entityId],
    )
  ).rows[0];
}
async function saveMapping(
  q: QueryFn,
  p: string,
  post: any,
  externalId: string,
  fields: Fields,
  externalPath?: string,
) {
  await q(
    `INSERT INTO external_mappings(provider,entity_type,entity_id,external_id,external_path,baseline,field_hashes,synced_version,deleted_at) VALUES($1,'marketing_post',$2,$3,$4,$5::jsonb,$6::jsonb,$7,$8) ON CONFLICT(provider,entity_type,entity_id) DO UPDATE SET baseline=EXCLUDED.baseline,field_hashes=EXCLUDED.field_hashes,synced_version=EXCLUDED.synced_version,external_path=COALESCE(EXCLUDED.external_path,external_mappings.external_path),deleted_at=EXCLUDED.deleted_at,updated_at=now()`,
    [
      p,
      post.id,
      externalId,
      externalPath ?? null,
      JSON.stringify(fields),
      JSON.stringify(hashes(fields)),
      post.version,
      fields.deletedAt ?? null,
    ],
  );
}
function rawStatusFields(
  p: string,
  fields: Fields,
  raw: unknown,
  post: any,
  required = false,
): Fields {
  if (p !== 'external') return fields;
  if (raw === undefined) {
    if (required)
      throw new PlatformError(
        400,
        'raw_status_required',
        'External write confirmation requires the raw source status for every delivery',
      );
    return fields;
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw))
    throw new PlatformError(
      400,
      'invalid_raw_status',
      'External raw statuses must be an object keyed by delivery ID',
    );
  const statuses = raw as Fields,
    ids = new Set(post.deliveries.map((d: any) => d.id));
  if (
    Object.entries(statuses).some(
      ([id, value]) => !ids.has(id) || typeof value !== 'string' || value.length > 300,
    ) ||
    (required && post.deliveries.some((d: any) => typeof statuses[d.id] !== 'string'))
  )
    throw new PlatformError(
      400,
      'invalid_raw_status',
      'External raw statuses must match the confirmed delivery IDs',
    );
  return { ...fields, externalRawStatuses: { ...(fields.externalRawStatuses ?? {}), ...statuses } };
}
function withRawPublicationClaims(
  external: Fields,
  rawStatuses: Fields | undefined,
  base: Fields,
  openFields: string[] = [],
) {
  const fields = { ...external };
  delete fields.externalRawStatuses; // Confirmation is accepted only through the validated source envelope.
  for (const [id, value] of Object.entries(rawStatuses ?? {})) {
    const field = `delivery:${id}:status`;
    if (
      (value === 'published' || (/发布/.test(value) && !/未|待|定时/.test(value))) &&
      (base.externalRawStatuses?.[id] !== value || openFields.includes(field))
    )
      fields[field] = 'published';
  }
  return fields;
}
async function conflict(q: QueryFn, p: string, entityId: string, entry: Fields) {
  await q(
    `INSERT INTO sync_conflicts(id,provider,entity_type,entity_id,field,baseline,local_value,external_value) VALUES($1,$2,'marketing_post',$3,$4,$5::jsonb,$6::jsonb,$7::jsonb) ON CONFLICT(provider,entity_type,entity_id,field) WHERE status='open' DO UPDATE SET baseline=EXCLUDED.baseline,local_value=EXCLUDED.local_value,external_value=EXCLUDED.external_value`,
    [
      randomUUID(),
      p,
      entityId,
      entry.field,
      JSON.stringify(entry.baseline ?? null),
      JSON.stringify(entry.localValue ?? null),
      JSON.stringify(entry.externalValue ?? null),
    ],
  );
  await q(
    "UPDATE sync_outbox SET status='conflict',last_error='Field conflict requires review',lease_token=NULL,locked_at=NULL WHERE entity_id=$1 AND provider=$2 AND status IN ('pending','failed','processing')",
    [entityId, p],
  );
}
/** A remote label is an unverified claim, including when repeated after its first import. */
async function publicationClaims(
  q: QueryFn,
  p: string,
  post: any,
  external: Fields,
  base: Fields,
  actor: Actor,
  op: string,
  rawStatuses?: Fields,
) {
  const openFields = rawStatuses
    ? (
        await q(
          "SELECT field FROM sync_conflicts WHERE provider=$1 AND entity_type='marketing_post' AND entity_id=$2 AND status='open' AND external_value='\"published\"'::jsonb",
          [p, post.id],
        )
      ).rows.map((r) => r.field)
    : [];
  const fields = withRawPublicationClaims(external, rawStatuses, base, openFields),
    claims: Fields[] = [];
  const current = canonicalPost(post);
  for (const [field, value] of Object.entries(fields)) {
    if (
      (field !== 'status' && !/^delivery:.+:status$/.test(field)) ||
      value !== 'published' ||
      current[field] === 'published'
    )
      continue;
    const entry = {
      field,
      baseline: base[field] ?? null,
      localValue: current[field] ?? null,
      externalValue: value,
    };
    const known =
      (
        await q(
          "SELECT 1 FROM sync_conflicts WHERE provider=$1 AND entity_type='marketing_post' AND entity_id=$2 AND field=$3 AND status='open' AND external_value=$4::jsonb",
          [p, post.id, field, JSON.stringify(value)],
        )
      ).rows.length > 0;
    await conflict(q, p, post.id, entry);
    if (!known)
      await audit(q, op, actor, 'unverified_publication_claim', 'marketing_post', post.id, null, {
        provider: p,
        field,
        rawStatus: rawStatuses?.[field.slice('delivery:'.length, -':status'.length)] ?? value,
        evidenceVerified: false,
      });
    delete fields[field];
    claims.push(entry);
  }
  return { fields, claims };
}
async function applyFields(q: QueryFn, post: any, fields: Fields, actor: Actor, op: string) {
  if (fields.projectId !== undefined && fields.projectId !== post.projectId)
    throw new PlatformError(
      400,
      'immutable_project',
      'External synchronization cannot move a topic to another project',
    );
  const current = canonicalPost(post);
  const delta: Fields = {};
  for (const key of managed)
    if (
      key !== 'deletedAt' &&
      key !== 'projectId' &&
      key in fields &&
      stableHash(fields[key]) !== stableHash(current[key])
    )
      delta[key] = fields[key];
  // An external status label alone never proves publication.
  if (delta.status === 'published')
    throw new PlatformError(
      400,
      'evidence_required',
      'External published status requires a verified action',
    );
  let updated = post;
  if (Object.keys(delta).length)
    updated = await updatePost(
      q,
      { id: post.id, expectedVersion: post.version, ...delta },
      actor,
      op,
    );
  if (updated.approvalInvalidated) {
    fields = { ...fields };
    for (const d of updated.deliveries)
      if (
        d.status !== 'published' &&
        ['approved', 'scheduled', 'published'].includes(fields[`delivery:${d.id}:status`])
      )
        fields[`delivery:${d.id}:status`] = 'pending_review';
  }
  for (const delivery of updated.deliveries) {
    const change: Fields = {};
    for (const key of deliveryFields) {
      const field = `delivery:${delivery.id}:${key}`;
      if (
        field in fields &&
        stableHash(fields[field]) !== stableHash(canonicalPost(updated)[field])
      )
        change[key] = fields[field];
    }
    if (Object.keys(change).length)
      updated = await updateDelivery(
        q,
        { id: delivery.id, expectedVersion: delivery.version, ...change },
        actor,
        op,
      );
  }
  if ('deletedAt' in fields && fields.deletedAt !== post.deletedAt) {
    if (
      fields.deletedAt !== null &&
      (!fields.deletedAt || !Number.isFinite(Date.parse(fields.deletedAt)))
    )
      throw new PlatformError(400, 'invalid_tombstone', 'Invalid tombstone timestamp');
    await q(
      'UPDATE marketing_posts SET deleted_at=$2,version=version+1,updated_at=now() WHERE id=$1',
      [post.id, fields.deletedAt],
    );
    updated = await enqueuePost(q, post.id);
    await audit(q, op, actor, 'sync_tombstone', 'marketing_post', post.id, post, updated);
  }
  return updated;
}
async function pull(q: QueryFn, input: Fields, actor: Actor, op: string) {
  const p = provider(input);
  const pages = Array.isArray(input.pages) ? input.pages : [];
  const records = pages.length
    ? pages.flatMap((page: any) => (Array.isArray(page.records) ? page.records : []))
    : input.records;
  if (!Array.isArray(records) || records.length > 10000)
    throw new PlatformError(400, 'invalid_snapshot', 'Snapshot records are required');
  const complete = completeSnapshot(pages);
  const seen: string[] = [];
  const results: any[] = [];
  for (const record of records) {
    if (
      typeof record.externalId !== 'string' ||
      !record.fields ||
      typeof record.fields !== 'object'
    )
      throw new PlatformError(400, 'invalid_record', 'External ID and managed fields are required');
    if (seen.includes(record.externalId))
      throw new PlatformError(400, 'duplicate_external_id', 'Duplicate external ID');
    seen.push(record.externalId);
    const m = (
      await q(
        "SELECT * FROM external_mappings WHERE provider=$1 AND entity_type='marketing_post' AND external_id=$2 FOR UPDATE",
        [p, record.externalId],
      )
    ).rows[0];
    const entityId = m?.entity_id ?? record.entityId ?? record.externalId;
    let exists = (await q('SELECT id FROM marketing_posts WHERE id=$1 FOR UPDATE', [entityId]))
      .rows[0];
    if (!exists) {
      if (record.expectedVersion !== 0)
        throw new PlatformError(
          409,
          'version_conflict',
          'New external records require expectedVersion 0',
        );
      const fields = record.fields;
      if (!fields.projectId || !fields.title)
        throw new PlatformError(
          400,
          'project_required',
          'New external records require projectId and title',
        );
      const deliveries = Array.isArray(fields.deliveries)
        ? fields.deliveries.map((d: any, index: number) => ({
            ...d,
            id: d.id ?? `${entityId}:${index}`,
          }))
        : [];
      const external = withRawPublicationClaims(
        { ...fields, ...canonicalPost({ ...fields, deliveries }) },
        p === 'external' ? record.rawStatuses : undefined,
        {},
      );
      const claimed =
        external.status === 'published' ||
        Object.entries(external).some(
          ([field, value]) => /^delivery:.+:status$/.test(field) && value === 'published',
        );
      const post = await createPost(
        q,
        {
          ...fields,
          deliveries,
          id: entityId,
          expectedVersion: 0,
          status: claimed ? 'pending_review' : fields.status,
        },
        actor,
        op,
      );
      const confirmed = rawStatusFields(p, canonicalPost(post), record.rawStatuses, post);
      const { claims } = await publicationClaims(
        q,
        p,
        post,
        external,
        {},
        actor,
        op,
        p === 'external' ? record.rawStatuses : undefined,
      );
      await saveMapping(q, p, post, record.externalId, confirmed, record.externalPath);
      results.push({
        id: entityId,
        version: post.version,
        created: true,
        conflicts: claims.map((c) => c.field),
      });
      continue;
    }
    const post = await readPost(q, entityId);
    if (record.expectedVersion !== post.version)
      throw new PlatformError(
        409,
        'version_conflict',
        'Refresh external snapshot against the current record',
        { id: entityId, currentVersion: post.version },
      );
    const base = m?.baseline ? canonicalPost(m.baseline) : {};
    // New schema baselines already use flattened field names.
    Object.assign(base, m?.baseline ?? {});
    rawStatusFields(p, base, record.rawStatuses, post);
    const publication = await publicationClaims(
      q,
      p,
      post,
      record.fields,
      base,
      actor,
      op,
      p === 'external' ? record.rawStatuses : undefined,
    );
    const { merged, conflicts } = threeWayMerge(base, canonicalPost(post), publication.fields);
    for (const c of conflicts) await conflict(q, p, entityId, c);
    const updated = await applyFields(q, post, merged, actor, op);
    const nextBaseline = {
      ...base,
      ...Object.fromEntries(
        Object.entries(publication.fields).filter(
          ([field]) => !conflicts.some((c) => c.field === field),
        ),
      ),
    };
    await saveMapping(
      q,
      p,
      updated,
      record.externalId,
      rawStatusFields(p, nextBaseline, record.rawStatuses, updated),
      record.externalPath,
    );
    results.push({
      id: entityId,
      version: updated.version,
      conflicts: [...publication.claims, ...conflicts].map((c) => c.field),
    });
  }
  let tombstones = 0;
  if (complete && input.allowDeletions === true) {
    const missing = (
      await q(
        "SELECT * FROM external_mappings WHERE provider=$1 AND entity_type='marketing_post' AND deleted_at IS NULL AND NOT(external_id=ANY($2::text[])) FOR UPDATE",
        [p, seen],
      )
    ).rows;
    for (const m of missing) {
      await q('SELECT id FROM marketing_posts WHERE id=$1 FOR UPDATE', [m.entity_id]);
      const post = await readPost(q, m.entity_id);
      if (post.deletedAt) continue;
      const local = canonicalPost(post);
      const base = canonicalPost(m.baseline);
      Object.assign(base, m.baseline);
      if (Object.keys(local).some((k) => stableHash(local[k]) !== stableHash(base[k]))) {
        await conflict(q, p, post.id, {
          field: 'deletedAt',
          baseline: null,
          localValue: null,
          externalValue: new Date().toISOString(),
        });
        continue;
      }
      const timestamp = new Date().toISOString();
      await applyFields(q, post, { ...local, deletedAt: timestamp }, actor, op);
      await q('UPDATE external_mappings SET deleted_at=$2,updated_at=now() WHERE id=$1', [
        m.id,
        timestamp,
      ]);
      tombstones++;
    }
  }
  return { items: results, complete, deletionsProtected: !complete, tombstones };
}
async function claim(q: QueryFn, input: Fields) {
  const p = provider(input);
  const limit = Math.max(1, Math.min(50, Number(input.limit) || 10));
  await q(
    "UPDATE sync_outbox SET status='pending',locked_at=NULL,lease_token=NULL WHERE provider=$1 AND status='processing' AND locked_at<now()-interval '5 minutes'",
    [p],
  );
  await q(
    "UPDATE sync_outbox o SET status='succeeded',completed_at=now(),last_error='Superseded by a newer local version' WHERE o.provider=$1 AND o.status IN ('pending','failed') AND EXISTS(SELECT 1 FROM sync_outbox n WHERE n.provider=o.provider AND n.entity_id=o.entity_id AND n.entity_version>o.entity_version)",
    [p],
  );
  const rows = (
    await q(
      "SELECT * FROM sync_outbox WHERE provider=$1 AND status IN ('pending','failed') AND available_at<=now() AND NOT EXISTS(SELECT 1 FROM sync_outbox active WHERE active.entity_id=sync_outbox.entity_id AND active.provider=sync_outbox.provider AND active.status='processing') AND NOT EXISTS(SELECT 1 FROM sync_conflicts c WHERE c.entity_id=sync_outbox.entity_id AND c.status='open') ORDER BY created_at FOR UPDATE SKIP LOCKED LIMIT $2",
      [p, limit],
    )
  ).rows;
  const jobs = [];
  for (const row of rows) {
    const leaseToken = randomUUID();
    await q(
      "UPDATE sync_outbox SET status='processing',attempts=attempts+1,locked_at=now(),lease_token=$2 WHERE id=$1",
      [row.id, leaseToken],
    );
    const m = await mapping(q, p, row.entity_id);
    jobs.push({ ...row, leaseToken, mapping: m ?? null, fields: canonicalPost(row.payload) });
  }
  return { jobs };
}
async function ack(q: QueryFn, input: Fields) {
  const row = (await q('SELECT * FROM sync_outbox WHERE id=$1 FOR UPDATE', [input.id])).rows[0];
  if (!row || row.status !== 'processing' || row.lease_token !== input.leaseToken)
    throw new PlatformError(409, 'lease_conflict', 'This job lease is no longer valid');
  if (input.ok === true) {
    const fields = canonicalPost(row.payload);
    if (input.fieldsHash !== stableHash(fields))
      throw new PlatformError(
        409,
        'payload_mismatch',
        'Adapter confirmation does not match this job',
      );
    const externalId =
      input.externalId ?? (await mapping(q, row.provider, row.entity_id))?.external_id;
    if (typeof externalId !== 'string' || !externalId)
      throw new PlatformError(
        400,
        'external_id_required',
        'Adapter must confirm a stable external ID',
      );
    await saveMapping(
      q,
      row.provider,
      row.payload,
      externalId,
      rawStatusFields(
        row.provider,
        fields,
        input.rawStatuses,
        row.payload,
        row.provider === 'external',
      ),
      input.externalPath,
    );
    await q(
      "UPDATE sync_outbox SET status='succeeded',completed_at=now(),last_error=NULL,lease_token=NULL WHERE id=$1",
      [row.id],
    );
  } else {
    await q(
      "UPDATE sync_outbox SET status='failed',last_error=$2,available_at=now()+make_interval(secs=>LEAST(3600,POWER(2,LEAST(attempts,10))::int*5)),lease_token=NULL WHERE id=$1",
      [row.id, String(input.error ?? 'Adapter failed').slice(0, 500)],
    );
  }
  return { id: row.id, status: input.ok === true ? 'succeeded' : 'failed' };
}
export async function syncService(action: string, input: Fields, actor: Actor) {
  if (action === 'get_sync_status') {
    requireScope(actor, 'read');
    return withDb(async (q) => {
      const params = input.entityId ? [input.entityId] : [];
      const where = input.entityId ? ' AND entity_id=$1' : '';
      return {
        outbox: (
          await q(
            `SELECT id,entity_id,provider,entity_version,status,attempts,last_error,created_at FROM sync_outbox WHERE true${where} ORDER BY created_at DESC LIMIT 200`,
            params,
          )
        ).rows,
        conflicts: (
          await q(
            `SELECT * FROM sync_conflicts WHERE status='open'${where} ORDER BY created_at DESC LIMIT 200`,
            params,
          )
        ).rows,
      };
    });
  }
  requireScope(actor, 'sync:write');
  if (action === 'reconcile_sync' && !input.retry && !input.conflictId) {
    return withDb(async (q) => ({
      preview: true,
      items: (
        await q(
          "SELECT id,entity_id,provider,status,last_error FROM sync_outbox WHERE status IN ('failed','conflict') ORDER BY created_at LIMIT 200",
        )
      ).rows,
    }));
  }
  return mutate(action, input, actor, 'sync:write', async (q, op) => {
    if (action === 'sync_pull') return pull(q, input, actor, op);
    if (action === 'sync_claim') return claim(q, input);
    if (action === 'sync_ack') return ack(q, input);
    if (action === 'sync_heartbeat') {
      const result = await q(
        "UPDATE sync_outbox SET locked_at=now() WHERE id=$1 AND lease_token=$2 AND status='processing' RETURNING id",
        [input.id, input.leaseToken],
      );
      if (!result.rows.length)
        throw new PlatformError(409, 'lease_conflict', 'This job lease is no longer valid');
      return { id: input.id, renewed: true };
    }
    if (action === 'reconcile_sync') {
      if (input.conflictId) {
        const c = (
          await q("SELECT * FROM sync_conflicts WHERE id=$1 AND status='open' FOR UPDATE", [
            input.conflictId,
          ])
        ).rows[0];
        if (!c) throw new PlatformError(404, 'not_found', 'Open conflict not found');
        if (!['local', 'external'].includes(input.resolution))
          throw new PlatformError(400, 'resolution_required', 'Choose local or external');
        await q('SELECT id FROM marketing_posts WHERE id=$1 FOR UPDATE', [c.entity_id]);
        const post = await readPost(q, c.entity_id);
        if (input.expectedVersion !== post.version)
          throw new PlatformError(409, 'version_conflict', 'Refresh before resolving a conflict', {
            currentVersion: post.version,
          });
        const fields = canonicalPost(post);
        fields[c.field] =
          input.resolution === 'local' ? canonicalPost(post)[c.field] : c.external_value;
        const updated = await applyFields(q, post, fields, actor, op);
        const m = await mapping(q, c.provider, c.entity_id);
        const base = { ...(m?.baseline ?? {}), [c.field]: c.external_value };
        if (m) await saveMapping(q, c.provider, updated, m.external_id, base, m.external_path);
        await q(
          "UPDATE sync_conflicts SET status='resolved',resolution=$2::jsonb,resolved_at=now() WHERE id=$1",
          [c.id, JSON.stringify({ choice: input.resolution, actor: actor.id })],
        );
        await q(
          "UPDATE sync_outbox SET status='pending',available_at=now() WHERE entity_id=$1 AND status='conflict' AND NOT EXISTS(SELECT 1 FROM sync_conflicts WHERE entity_id=$1 AND status='open')",
          [c.entity_id],
        );
        return { resolved: c.id, version: updated.version };
      }
      const failed = (
        await q(
          "SELECT id,entity_id,provider,status,last_error FROM sync_outbox WHERE status IN ('failed','conflict') ORDER BY created_at LIMIT 200",
        )
      ).rows;
      if (input.retry === true)
        await q("UPDATE sync_outbox SET status='pending',available_at=now() WHERE status='failed'");
      return {
        preview: input.preview !== false && !input.retry,
        items: failed,
        retried: input.retry ? failed.filter((r) => r.status === 'failed').length : 0,
      };
    }
    throw new PlatformError(400, 'unknown_action', 'Unknown synchronization operation');
  });
}
