import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { yihuimindConfig } from '../config';
import { withTransaction, type QueryFn } from '../db';
import { getShanghaiTodayStr, shiftDateStr } from '../mainline-board';
import { searchTerms, stableHash, readPost, audit, PlatformError } from './service';
import { canonicalPost } from './sync';

const json = (v: unknown) => JSON.stringify(v);
async function read(file: string) {
  return JSON.parse(await fs.readFile(file, 'utf8'));
}
async function readOptional<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.readFile(file, 'utf8')) as T;
  } catch (error: any) {
    if (error?.code === 'ENOENT') return fallback;
    throw error;
  }
}
const validDate = (value: unknown) =>
  typeof value === 'string' && Number.isFinite(new Date(value).getTime())
    ? new Date(value).toISOString()
    : new Date(0).toISOString();

/** Validate publication-shaped URLs, including Markdown links, against their actual platform. */
export function legacyPublishedUrl(value: unknown, platform?: string): string | null {
  const matches = typeof value === 'string' ? (value.match(/https:\/\/[^\s\]()<>'"]+/g) ?? []) : [];
  for (const candidate of matches) {
    let url: URL;
    try {
      url = new URL(candidate);
    } catch {
      continue;
    }
    if (url.protocol !== 'https:' || url.username || url.password) continue;
    const host = url.hostname.toLowerCase().replace(/^www\./, '');
    const p = url.pathname;
    let family: string | undefined;
    if (
      ['x.com', 'twitter.com', 'mobile.twitter.com'].includes(host) &&
      /^\/[^/]+\/status\/\d+/.test(p)
    )
      family = 'x';
    else if (
      ['threads.net', 'threads.com'].includes(host) &&
      (/\/post\//.test(p) || /^\/t\//.test(p))
    )
      family = 'threads';
    else if (host === 'instagram.com' && /^\/(p|reel|tv)\/[^/]+/.test(p)) family = 'instagram';
    else if (
      (host === 'tiktok.com' && /^\/@[^/]+\/video\/\d+/.test(p)) ||
      (['vm.tiktok.com', 'vt.tiktok.com'].includes(host) && p.length > 2)
    )
      family = 'tiktok';
    else if (
      (host === 'youtube.com' &&
        (/^\/(shorts|live)\/[^/]+/.test(p) || (p === '/watch' && url.searchParams.has('v')))) ||
      (host === 'youtu.be' && p.length > 2)
    )
      family = 'youtube';
    else if (
      (['facebook.com', 'm.facebook.com'].includes(host) &&
        (/\/(posts|videos|reel|share)\//.test(p) || /\/(permalink|story)\.php/.test(p))) ||
      (host === 'fb.watch' && p.length > 2)
    )
      family = 'facebook';
    else if (
      (host === 'bilibili.com' && /^\/video\//.test(p)) ||
      (host === 'b23.tv' && p.length > 2)
    )
      family = 'bilibili';
    else if (
      (host === 'xiaohongshu.com' && /^\/(explore|discovery\/item)\//.test(p)) ||
      (host === 'xhslink.com' && p.length > 2)
    )
      family = 'xiaohongshu';
    else if (
      (host === 'douyin.com' && /^\/video\//.test(p)) ||
      (host === 'v.douyin.com' && p.length > 2)
    )
      family = 'douyin';
    else if (host === 'mp.weixin.qq.com' && /^\/s\//.test(p)) family = 'wechat';
    if (!family) continue;
    if (platform) {
      const normalized = /twitter|^x(?:\s|$|\()/i.test(platform)
        ? 'x'
        : /threads/i.test(platform)
          ? 'threads'
          : /instagram/i.test(platform)
            ? 'instagram'
            : /tiktok/i.test(platform)
              ? 'tiktok'
              : /youtube|油管/i.test(platform)
                ? 'youtube'
                : /facebook/i.test(platform)
                  ? 'facebook'
                  : /bilibili|b站/i.test(platform)
                    ? 'bilibili'
                    : /小红书|xiaohongshu/i.test(platform)
                      ? 'xiaohongshu'
                      : /抖音|douyin/i.test(platform)
                        ? 'douyin'
                        : /微信|wechat/i.test(platform)
                          ? 'wechat'
                          : platform.toLowerCase();
      if (normalized !== family) continue;
    }
    return url.toString();
  }
  return null;
}

export function normalizeLegacyRecord(
  record: Record<string, any>,
  now = Date.now(),
  platform?: string,
) {
  const label = String(record.status ?? '');
  let status = 'draft';
  let reason = 'legacy_status_label';
  if (/已发布|^published$/i.test(label)) status = 'published';
  else if (/已定时|scheduled/i.test(label)) status = 'scheduled';
  else if (/已批准|已审核|approved/i.test(label)) status = 'approved';
  else if (/待审|pending.review/i.test(label)) status = 'pending_review';
  else if (/取消|cancel/i.test(label)) status = 'cancelled';
  else if (/失败|failed/i.test(label)) status = 'failed';
  const publishedUrl = legacyPublishedUrl(record.publishedUrl ?? record.published_url, platform);
  const rawScheduled =
    record.scheduledIso ?? record.scheduled_iso ?? record.scheduledAt ?? record.scheduled_at;
  const scheduled =
    typeof rawScheduled === 'number' ? rawScheduled : Date.parse(String(rawScheduled ?? ''));
  const nativeSchedule = /将于|已定时|原生定时|已排入|scheduled/i.test(String(record.notes ?? ''));
  if (
    status === 'published' &&
    !publishedUrl &&
    (nativeSchedule || (Number.isFinite(scheduled) && scheduled > now))
  ) {
    status = 'scheduled';
    reason = nativeSchedule
      ? 'native_schedule_note_without_publication_evidence'
      : 'future_schedule_without_publication_evidence';
  } else if (status === 'published') {
    reason = publishedUrl
      ? 'publication_url_present_not_live_verified'
      : 'legacy_published_label_unverified';
  }
  if (
    status === 'published' &&
    !platform &&
    Array.isArray(record.platforms) &&
    record.platforms.length > 1 &&
    record.platforms.some(
      (entry: unknown) => normalizeLegacyRecord(record, now, String(entry)).status === 'scheduled',
    )
  ) {
    status = 'scheduled';
    reason = 'mixed_platform_publication_evidence';
  }
  return { status, reason, publishedUrl };
}

export function normalizeLegacyStatus(record: unknown, now = Date.now()) {
  return normalizeLegacyRecord(
    record && typeof record === 'object' ? (record as Record<string, any>) : { status: record },
    now,
  ).status;
}

const nullableDate = (value: unknown) =>
  typeof value === 'string' && Number.isFinite(Date.parse(value))
    ? new Date(value).toISOString()
    : null;

export async function importLegacyAction(
  q: QueryFn,
  projectId: string,
  a: Record<string, any>,
  archiveRef: string,
) {
  const actionId = `${projectId}:${a.id}`;
  const result = await q(
    `INSERT INTO marketing_actions(id,project_id,action_date,timezone,channel,title,published_url,evidence,metadata,recorded_at,status,evidence_verified) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11,false) ON CONFLICT DO NOTHING RETURNING id`,
    [
      actionId,
      projectId,
      a.date,
      a.timezone ?? yihuimindConfig.locale.timezone,
      a.channel,
      a.title,
      typeof a.url === 'string' ? a.url : null,
      json({
        verification: 'legacy_unverified',
        source: a.source ?? null,
        archiveRef,
        verifiedAt: a.verifiedAt ?? a.evidence?.verifiedAt ?? null,
      }),
      json({ ...a, legacyId: a.id }),
      nullableDate(a.recordedAt),
      a.status ?? 'published',
    ],
  );
  return result.rows.length;
}

/** Every historical action ledger is imported, independently of active metric collection. */
export async function importLegacyActionFiles(q: QueryFn, root: string) {
  const directory = path.join(root, 'src/data/marketing-actions');
  const files = await fs.readdir(directory, { withFileTypes: true }).catch((error) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  let imported = 0;
  for (const file of files
    .filter((entry) => entry.isFile() && entry.name.endsWith('.json'))
    .sort((a, b) => a.name.localeCompare(b.name))) {
    const archiveRef = `src/data/marketing-actions/${file.name}`;
    const payload = await read(path.join(directory, file.name));
    if (!('items' in payload)) continue;
    if (!Array.isArray(payload.items)) {
      throw new PlatformError(
        400,
        'invalid_action_ledger',
        `Invalid historical action ledger: ${archiveRef}`,
      );
    }
    const projectId = payload.project ?? payload.projectId ?? path.basename(file.name, '.json');
    if (typeof projectId !== 'string' || !projectId.trim()) {
      throw new PlatformError(
        400,
        'invalid_action_ledger',
        `Missing project in historical action ledger: ${archiveRef}`,
      );
    }
    for (const action of payload.items)
      imported += await importLegacyAction(q, projectId, action, archiveRef);
  }
  return imported;
}

export async function indexDocument(
  q: QueryFn,
  root: string,
  entry: Record<string, any>,
  existingHashes?: ReadonlyMap<string, string>,
) {
  const sourcePath = String(entry.sourcePath ?? '');
  let body = '';
  const absolute = path.resolve(root, sourcePath);
  const contentRoot = path.resolve(root, 'content');
  if (absolute.startsWith(`${contentRoot}${path.sep}`) && /\.mdx?$/i.test(sourcePath)) {
    body = await fs.readFile(absolute, 'utf8').catch(() => '');
  }
  const searchText = [
    entry.title,
    entry.summary,
    Array.isArray(entry.tags) ? entry.tags.join(' ') : '',
    body,
  ]
    .filter(Boolean)
    .join('\n');
  const hash = stableHash({ entry, body, indexVersion: 3 });
  const oldRow = existingHashes
    ? existingHashes.get(String(entry.id))
    : (await q('SELECT body_hash, deleted_at FROM documents WHERE id=$1', [entry.id])).rows[0];
  const oldHash = typeof oldRow === 'string' ? oldRow : oldRow?.body_hash;
  const wasDeleted = typeof oldRow === 'object' && oldRow !== null && Boolean(oldRow.deleted_at);
  if (oldHash === hash && !wasDeleted) return false;
  const projectId = String(entry.projectId ?? entry.href?.split('/')[2] ?? 'unclassified');
  const terms = searchTerms(searchText);
  await q(
    `INSERT INTO documents(id,project_id,title,href,source_path,metadata,body_hash,search_text,created_at,updated_at,search_terms,deleted_at) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7,$8,$9,$10,$11::text[],NULL) ON CONFLICT(id) DO UPDATE SET project_id=EXCLUDED.project_id,title=EXCLUDED.title,href=EXCLUDED.href,source_path=EXCLUDED.source_path,metadata=EXCLUDED.metadata,body_hash=EXCLUDED.body_hash,search_text=EXCLUDED.search_text,search_terms=EXCLUDED.search_terms,deleted_at=NULL,version=documents.version+1,updated_at=EXCLUDED.updated_at`,
    [
      entry.id,
      projectId,
      entry.title,
      entry.href,
      sourcePath,
      json(entry),
      hash,
      searchText,
      validDate(entry.createdAt),
      validDate(entry.updatedAt),
      terms,
    ],
  );
  return true;
}

export async function importMetricBundle(
  q: QueryFn,
  projectId: string,
  bundleKey: string,
  payload: Record<string, any>,
  archiveRef: string,
  manifest: Record<string, any> = {},
  options: { actorId?: string; expectedVersion?: number; correctionReason?: string } = {},
) {
  await q('SELECT pg_advisory_xact_lock(hashtextextended($1,0))', [
    `metric-bundle:${projectId}:${bundleKey}`,
  ]);
  const operationId = randomUUID();
  const actor = { id: options.actorId ?? 'canonical-snapshot-import', scopes: ['metrics:write'] };
  const hash = stableHash(payload);
  const old = (
    await q(
      'SELECT body_hash,version FROM metric_bundles WHERE project_id=$1 AND bundle_key=$2 FOR UPDATE',
      [projectId, bundleKey],
    )
  ).rows[0];
  if (options.expectedVersion !== undefined && options.expectedVersion !== (old?.version ?? 0)) {
    throw new PlatformError(409, 'version_conflict', 'Metric bundle changed', {
      projectId,
      bundleKey,
      currentVersion: old?.version ?? 0,
    });
  }
  if (old?.body_hash === hash) return false;
  if (old && options.expectedVersion === undefined) return false;
  if (old && (typeof options.correctionReason !== 'string' || !options.correctionReason.trim())) {
    throw new PlatformError(
      400,
      'correction_reason_required',
      'Replacing an existing metric bundle requires a correctionReason',
    );
  }
  const source = String(payload.source ?? bundleKey);
  const timezone = String(
    payload.timezone ?? (/gsc/.test(bundleKey) ? 'America/Los_Angeles' : 'UTC'),
  );
  await q(
    `INSERT INTO metric_bundles(project_id,bundle_key,payload,source,timezone,archive_ref,body_hash) VALUES($1,$2,$3::jsonb,$4,$5,$6,$7) ON CONFLICT(project_id,bundle_key) DO UPDATE SET payload=EXCLUDED.payload,source=EXCLUDED.source,timezone=EXCLUDED.timezone,archive_ref=EXCLUDED.archive_ref,body_hash=EXCLUDED.body_hash,version=metric_bundles.version+1,updated_at=now()`,
    [projectId, bundleKey, json(payload), source, timezone, archiveRef, hash],
  );
  await audit(
    q,
    operationId,
    actor,
    'import_metric_bundle',
    'metric_bundle',
    `${projectId}:${bundleKey}`,
    old ?? null,
    {
      bodyHash: hash,
      archiveRef,
      source,
      timezone,
      expectedVersion: old?.version ?? 0,
      correctionReason: options.correctionReason ?? 'canonical_snapshot_import',
    },
  );
  if (
    !['oa-daily', 'gsc-daily', 'product-daily'].includes(bundleKey) ||
    !Array.isArray(payload.rows)
  )
    return true;
  const runId = `snapshot:${projectId}:${bundleKey}:${hash}`;
  await q(
    'INSERT INTO ingestion_runs(id,project_id,source,status,timezone,archive_ref,parameters,completed_at) VALUES($1,$2,$3,$4,$5,$6,$7::jsonb,now()) ON CONFLICT DO NOTHING',
    [
      runId,
      projectId,
      source,
      'completed',
      timezone,
      archiveRef,
      json({ kind: 'canonical_snapshot_import', bundleKey, sha256: hash, manifest }),
    ],
  );
  const series = new Set<string>();
  for (const row of payload.rows) {
    if (typeof row.date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(row.date)) continue;
    for (const [metric, value] of Object.entries(row)) {
      if (metric === 'date' || (value !== null && typeof value !== 'number')) continue;
      if (typeof value === 'number' && !Number.isFinite(value)) continue;
      const metricName = `${bundleKey}.${metric}`;
      const seriesId = stableHash({ projectId, source, metric: metricName, timezone });
      if (!series.has(seriesId)) {
        await q(
          'INSERT INTO metric_series(id,project_id,source,metric,timezone,metadata) VALUES($1,$2,$3,$4,$5,$6::jsonb) ON CONFLICT DO NOTHING',
          [
            seriesId,
            projectId,
            source,
            metricName,
            timezone,
            json({ bundleKey, field: metric, note: payload.note ?? null }),
          ],
        );
        series.add(seriesId);
      }
      const previous = (
        await q(
          'SELECT value,missing_reason,version,run_id,archive_ref FROM metric_points WHERE series_id=$1 AND date=$2 FOR UPDATE',
          [seriesId, row.date],
        )
      ).rows[0];
      await q(
        `INSERT INTO metric_points(series_id,date,value,missing_reason,run_id,archive_ref) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(series_id,date) DO UPDATE SET value=EXCLUDED.value,missing_reason=EXCLUDED.missing_reason,run_id=EXCLUDED.run_id,archive_ref=EXCLUDED.archive_ref,version=metric_points.version+1,updated_at=now() WHERE metric_points.value IS DISTINCT FROM EXCLUDED.value OR metric_points.missing_reason IS DISTINCT FROM EXCLUDED.missing_reason`,
        [
          seriesId,
          row.date,
          value,
          value === null
            ? String(row.missingReason ?? payload.missingReason ?? 'not_collected')
            : null,
          runId,
          archiveRef,
        ],
      );
      if (
        previous &&
        (previous.value !== value ||
          previous.missing_reason !==
            (value === null
              ? String(row.missingReason ?? payload.missingReason ?? 'not_collected')
              : null))
      ) {
        await audit(
          q,
          operationId,
          actor,
          'correct_metric_point',
          'metric_point',
          `${seriesId}:${row.date}`,
          previous,
          {
            value,
            runId,
            archiveRef,
            expectedVersion: previous.version,
            correctionReason: options.correctionReason ?? 'canonical_snapshot_import',
          },
        );
      }
    }
  }
  return true;
}

function inferProjectId(record: Record<string, any>): string {
  if (typeof record.projectId === 'string' && record.projectId.trim())
    return record.projectId.trim();
  const haystack =
    `${record.markdownPath ?? ''} ${record.title ?? ''} ${record.account ?? ''}`.toLowerCase();
  const matched = yihuimindConfig.dashboard.projects.find(
    (p) => haystack.includes(p.key.toLowerCase()) || haystack.includes(p.label.toLowerCase()),
  );
  return matched?.key ?? yihuimindConfig.marketing.defaultProjectId;
}

/** Safe re-runnable snapshot import on an existing transaction/query handle. */
export async function seedWorkspaceWithQuery(
  q: QueryFn,
  root = process.cwd(),
  options: { documents?: boolean; metrics?: boolean } = {},
) {
  const home = await readOptional<{ recentProjects?: any[] }>(
    path.join(root, 'src/data/home-directory.json'),
    { recentProjects: [] },
  );
  const docsProjects = await readOptional<any[]>(
    path.join(root, 'src/data/docs-projects.json'),
    [],
  );
  const docs = await readOptional<any[]>(path.join(root, 'src/data/documents.json'), []);
  const schedule = await readOptional<{ records?: any[] }>(
    path.join(root, 'src/data/marketing/schedule.json'),
    { records: [] },
  );
  const manifest = await readOptional<Record<string, any>>(
    path.join(root, 'src/data/metrics/manifest.json'),
    {},
  );
  const mainlineTasks = await readOptional<any[]>(
    path.join(root, 'src/data/mainline-tasks-seed.json'),
    [],
  );

  const summary = {
    projects: 0,
    documents: 0,
    posts: 0,
    deliveries: 0,
    bundles: 0,
    actions: 0,
    tasks: 0,
  };

  {
    await q('SELECT pg_advisory_xact_lock(73629419)');
    const homeIds = new Set((home.recentProjects ?? []).map((p: any) => p.id));
    const projectSeeds = [
      ...(home.recentProjects ?? []).map((p: any) => ({ ...p, homeVisible: true })),
      ...docsProjects
        .filter((p: any) => !homeIds.has(p.id))
        .map((p: any) => ({ ...p, homeVisible: false })),
    ];
    for (const p of projectSeeds) {
      const created = await q(
        'INSERT INTO projects(id,title,description,href,metadata,updated_at) VALUES($1,$2,$3,$4,$5::jsonb,$6) ON CONFLICT DO NOTHING RETURNING id',
        [p.id, p.title, p.description ?? '', p.href, json(p), validDate(p.updatedAt)],
      );
      summary.projects += created.rows.length;
    }

    if (options.documents !== false) {
      for (const entry of docs) {
        if (await indexDocument(q, root, entry)) summary.documents++;
      }
    }

    const seedToday = getShanghaiTodayStr();
    for (const task of mainlineTasks) {
      const resolvedDate =
        typeof task?.dayOffset === 'number' && Number.isInteger(task.dayOffset)
          ? shiftDateStr(seedToday, task.dayOffset)
          : task?.taskDate
            ? String(task.taskDate)
            : '';
      if (!task?.id || !resolvedDate || !task?.title) continue;
      const inserted = await q(
        `INSERT INTO mainline_tasks(id,task_date,title,project_tag,scope,status,sort_order) VALUES($1,$2::date,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id`,
        [
          String(task.id),
          resolvedDate,
          String(task.title),
          String(task.projectTag ?? ''),
          task.scope === 'personal' ? 'personal' : 'company',
          ['todo', 'in_progress', 'done'].includes(task.status) ? task.status : 'todo',
          Number.isInteger(task.sortOrder) ? task.sortOrder : 0,
        ],
      );
      summary.tasks += inserted.rows.length;
    }

    for (const record of schedule.records ?? []) {
      const postId = String(record.recordId ?? record.record_id);
      const normalized = normalizeLegacyRecord(record);
      const status = normalized.status;
      const projectId = inferProjectId(record);
      const assets = String(record.localAssetPath ?? record.local_asset_path ?? '')
        .split(/\s+/)
        .map((s) => s.trim())
        .filter((s) => /^https:\/\//.test(s));
      const inserted = await q(
        'INSERT INTO marketing_posts(id,project_id,title,body,comment_content,language,status,asset_urls,metadata,markdown_path,legacy_href) VALUES($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9::jsonb,$10,$11) ON CONFLICT DO NOTHING RETURNING id',
        [
          postId,
          projectId,
          record.title ?? 'Untitled',
          record.bodyContent ?? record.main_content ?? '',
          record.commentContent ?? record.comment_content ?? '',
          record.language ?? '',
          status,
          json(assets),
          json({
            ...record,
            rawRecord: record,
            legacyStatus: record.status,
            legacyId: postId,
            statusInference: normalized.reason,
          }),
          record.markdownPath ?? record.markdown_path ?? null,
          record.docUrl ?? record.doc_url ?? null,
        ],
      );
      if (!inserted.rows.length) continue;
      summary.posts++;
      const platforms = record.platforms?.length ? record.platforms : ['unknown'];
      const scheduled =
        record.scheduledIso ??
        record.scheduled_iso ??
        (record.scheduledAt ? new Date(record.scheduledAt).toISOString() : null);
      for (let i = 0; i < platforms.length; i++) {
        const platform = String(platforms[i]);
        const deliveryState = normalizeLegacyRecord(record, Date.now(), platform);
        const bio = /instagram|tiktok/i.test(platform);
        const deliveryId = `${postId}:${i}`;
        await q(
          'INSERT INTO marketing_deliveries(id,post_id,platform,account,language,scheduled_at,status,native_scheduled,platform_sync_status,link_mode,comment_content,published_url,metadata) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13::jsonb) ON CONFLICT DO NOTHING',
          [
            deliveryId,
            postId,
            platform,
            record.account ?? '',
            record.language ?? '',
            scheduled,
            deliveryState.status,
            deliveryState.status === 'scheduled',
            deliveryState.status === 'scheduled' ? 'synced' : 'not_required',
            bio ? 'bio' : 'comment',
            bio ? '' : (record.commentContent ?? record.comment_content ?? ''),
            deliveryState.publishedUrl,
            json({
              legacyRecordId: postId,
              legacyStatus: record.status,
              statusInference: deliveryState.reason,
              legacyPublishedUrl: record.publishedUrl ?? record.published_url ?? null,
              importedPlatformSplit: platforms.length > 1,
              originalComment: bio ? (record.commentContent ?? null) : null,
            }),
          ],
        );
        summary.deliveries++;
      }
      if (
        status === 'published' &&
        (
          await q(
            "SELECT 1 FROM marketing_deliveries WHERE post_id=$1 AND status='scheduled' LIMIT 1",
            [postId],
          )
        ).rows.length
      ) {
        await q(
          'UPDATE marketing_posts SET status=\'scheduled\',metadata=metadata||\'{"statusInference":"mixed_platform_publication_evidence"}\'::jsonb WHERE id=$1',
          [postId],
        );
      }
      const seededPost = await readPost(q, postId);
      const baseline = canonicalPost(seededPost);
      for (const provider of ['markdown', 'external']) {
        const sourceBaseline =
          provider === 'external'
            ? {
                ...baseline,
                externalRawStatuses: Object.fromEntries(
                  seededPost.deliveries.map((d) => [d.id, String(record.status ?? '')]),
                ),
              }
            : baseline;
        await q(
          'INSERT INTO external_mappings(provider,entity_type,entity_id,external_id,external_path,baseline,field_hashes,synced_version) VALUES($1,$2,$3,$4,$5,$6::jsonb,$7::jsonb,1) ON CONFLICT DO NOTHING',
          [
            provider,
            'marketing_post',
            postId,
            postId,
            provider === 'markdown' ? (record.markdownPath ?? null) : null,
            json(sourceBaseline),
            json(
              Object.fromEntries(
                Object.entries(sourceBaseline).map(([k, v]) => [k, stableHash(v)]),
              ),
            ),
          ],
        );
      }
    }

    if (options.metrics !== false) {
      if (Object.keys(manifest).length > 0) {
        await importMetricBundle(
          q,
          '_global',
          'manifest',
          manifest,
          'src/data/metrics/manifest.json',
        );
      }
      const metricsRoot = path.join(root, 'src/data/metrics');
      const metricDirs = await fs.readdir(metricsRoot, { withFileTypes: true }).catch(() => []);
      const projectIds = new Set([
        ...yihuimindConfig.dashboard.projects.map((p) => p.key),
        ...metricDirs.filter((d) => d.isDirectory() && d.name !== 'raw').map((d) => d.name),
      ]);
      for (const projectId of projectIds) {
        for (const bundleKey of [
          'oa-daily',
          'oa-breakdowns',
          'gsc-daily',
          'gsc-top',
          'product-daily',
          'feedback',
          'events-health',
          'funnel',
        ]) {
          const file = `src/data/metrics/${projectId}/${bundleKey}.json`;
          const payload = await read(path.join(root, file)).catch(() => null);
          if (
            payload &&
            (await importMetricBundle(
              q,
              projectId,
              bundleKey,
              payload,
              file,
              manifest.sources?.[projectId]?.[bundleKey],
            ))
          ) {
            summary.bundles++;
          }
        }
      }
    }

    summary.actions = await importLegacyActionFiles(q, root);
    return summary;
  }
}

/** Safe re-runnable snapshot import: live posts, projects, tasks and metric bundles are never overwritten by stale JSON. */
export async function seedWorkspace(
  root = process.cwd(),
  options: { documents?: boolean; metrics?: boolean } = {},
) {
  return withTransaction((q) => seedWorkspaceWithQuery(q, root, options));
}
