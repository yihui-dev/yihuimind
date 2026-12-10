import fs from 'node:fs/promises';
import path from 'node:path';
import { canonicalPost } from '../../src/lib/platform/sync';
import { stableHash } from '../../src/lib/platform/service';
import { normalizeLegacyRecord } from '../../src/lib/platform/seed';
import { updateMarkdown } from '../../src/lib/platform/markdown';

export { updateMarkdown } from '../../src/lib/platform/markdown';

export type Invoke = (action: string, input: Record<string, any>) => Promise<any>;

const labels: Record<string, string> = {
  draft: '选题 / 待撰写',
  pending_review: '待审核',
  approved: '已批准',
  scheduled: '已定时',
  published: '已发布',
  cancelled: '已取消',
  failed: '失败',
};

function iso(value: unknown) {
  if (value == null || value === '') return null;
  const s = String(value);
  const date = new Date(
    typeof value === 'number' ? value : s.includes('T') ? s : `${s.replace(' ', 'T')}+08:00`,
  );
  if (!Number.isFinite(date.getTime())) throw new Error('External schedule is invalid');
  return date.toISOString();
}

function explicitStatus(value: unknown) {
  const text = String(value);
  const found = Object.keys(labels).find((key) => key === text || labels[key] === text);
  if (!found) throw new Error('External delivery status is invalid');
  return found;
}

function objectValue(value: unknown, name: string): Record<string, any> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error(`${name} must be a JSON object`);
  }
  return value;
}

export function markdownFields(markdown: string, post: Record<string, any>) {
  const result = canonicalPost(post);
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(markdown)?.[1] ?? '';
  const value = (key: string) => {
    const raw = new RegExp(`^${key}:[ \\t]*(.*)$`, 'm').exec(fm)?.[1]?.trimEnd();
    if (raw === undefined) return undefined;
    try {
      return JSON.parse(raw);
    } catch {
      return raw.replace(/^['"]|['"]$/g, '');
    }
  };
  const section = (heading: string) => {
    const segment = new RegExp(`^## ${heading}\\s*\\n([\\s\\S]*?)(?=^## |$(?![\\s\\S]))`, 'm').exec(
      markdown,
    )?.[1];
    return segment === undefined
      ? undefined
      : /```(?:text)?\r?\n([\s\S]*?)\r?\n```/.exec(segment)?.[1];
  };
  for (const [key, front] of [
    ['title', 'title'],
    ['language', 'language'],
  ] as const) {
    const v = value(front);
    if (v !== undefined) result[key] = String(v);
  }
  const body = section('一楼正文');
  const comment = section('二楼评论');
  if (body !== undefined) result.body = body;
  if (comment !== undefined) result.commentContent = comment;
  const schedule = value('scheduled_at');
  const remoteStatus = value('status');
  const asset = value('local_asset_path');
  const encoded = value('deliveries');
  const all = value('all_deliveries');
  if (asset !== undefined) {
    result.assetUrls = String(asset)
      .split(/\s+/)
      .filter((x) => x.startsWith('https://'));
  }
  if (remoteStatus !== undefined) {
    result.status =
      encoded !== undefined
        ? explicitStatus(remoteStatus)
        : normalizeLegacyRecord({
            status: remoteStatus,
            notes: post.metadata?.notes,
            scheduledAt: schedule,
            publishedUrl: post.deliveries
              ?.map((d: any) => d.publishedUrl)
              .filter(Boolean)
              .join(' '),
          }).status;
  }
  const tombstone = /<!-- ym:tombstone ([^ ]+) -->/.exec(markdown)?.[1];
  if (tombstone) result.deletedAt = tombstone;
  const deliveries = post.deliveries ?? [];
  const allFields = all == null ? null : objectValue(all, 'all_deliveries');
  if (encoded !== undefined) {
    const entries = objectValue(encoded, 'deliveries');
    for (const [id, entry] of Object.entries(entries)) {
      if (!deliveries.some((d: any) => d.id === id)) {
        throw new Error('Markdown contains an unknown delivery ID');
      }
      const fields = objectValue(entry, 'delivery');
      if ('scheduled_at' in fields) result[`delivery:${id}:scheduledAt`] = iso(fields.scheduled_at);
      if ('status' in fields) result[`delivery:${id}:status`] = explicitStatus(fields.status);
    }
  } else {
    if (
      schedule !== undefined &&
      !(allFields && 'scheduled_at' in allFields) &&
      new Set(deliveries.map((d: any) => iso(d.scheduledAt))).size > 1
    ) {
      throw new Error(
        'Legacy scheduled_at is ambiguous; use deliveries by ID or all_deliveries explicitly',
      );
    }
    if (
      remoteStatus !== undefined &&
      !(allFields && 'status' in allFields) &&
      new Set(deliveries.map((d: any) => d.status)).size > 1
    ) {
      throw new Error(
        'Legacy status is ambiguous; use deliveries by ID or all_deliveries explicitly',
      );
    }
    for (const d of deliveries) {
      if (schedule !== undefined) result[`delivery:${d.id}:scheduledAt`] = iso(schedule);
      if (remoteStatus !== undefined) {
        result[`delivery:${d.id}:status`] = normalizeLegacyRecord(
          {
            status: remoteStatus,
            notes: post.metadata?.notes,
            scheduledAt: schedule,
            publishedUrl: d.publishedUrl,
          },
          Date.now(),
          d.platform,
        ).status;
      }
    }
  }
  if (allFields) {
    for (const d of deliveries) {
      if ('scheduled_at' in allFields)
        result[`delivery:${d.id}:scheduledAt`] = iso(allFields.scheduled_at);
      if ('status' in allFields)
        result[`delivery:${d.id}:status`] = explicitStatus(allFields.status);
    }
  }
  return result;
}

export async function safeMarkdownPath(root: string, relative: string, create = false) {
  if (
    !relative.startsWith('content/docs/') ||
    path.isAbsolute(relative) ||
    relative.split(/[\\/]/).includes('..') ||
    !relative.endsWith('.md')
  ) {
    throw new Error('Only mapped Markdown documents under content/docs can be synchronized');
  }
  const realRoot = await fs.realpath(root);
  const target = path.resolve(realRoot, relative);
  const contentRoot = path.join(realRoot, 'content/docs');
  if (!target.startsWith(contentRoot + path.sep)) {
    throw new Error('Unsafe Markdown mapping');
  }
  let parent = path.dirname(target);
  const missing: string[] = [];
  while (true) {
    try {
      const real = await fs.realpath(parent);
      if (real !== contentRoot && !real.startsWith(contentRoot + path.sep)) {
        throw new Error('Markdown parent escapes content root');
      }
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      missing.unshift(parent);
      parent = path.dirname(parent);
    }
  }
  if (create) {
    for (const directory of missing) await fs.mkdir(directory);
  }
  try {
    const real = await fs.realpath(target);
    if (!real.startsWith(contentRoot + path.sep)) {
      throw new Error('Markdown symlink escapes content root');
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }
  return target;
}

export async function listAllPosts(invoke: Invoke) {
  let page = 1;
  const items: any[] = [];
  while (true) {
    const result = await invoke('list_marketing_posts', {
      page,
      pageSize: 200,
      includeDeleted: true,
    });
    items.push(...result.items);
    if (items.length >= result.total) break;
    if (!result.items.length) throw new Error('Incomplete service pagination');
    page++;
  }
  return items;
}

export class MarkdownAdapter {
  constructor(private root: string) {}
  async read(post: any) {
    const relative = post.markdownPath;
    if (!relative) return null;
    const target = await safeMarkdownPath(this.root, relative);
    try {
      return {
        externalId: post.id,
        entityId: post.id,
        externalPath: relative,
        expectedVersion: post.version,
        fields: markdownFields(await fs.readFile(target, 'utf8'), post),
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
      throw error;
    }
  }
  async write(job: any) {
    const relative = job.mapping?.external_path ?? job.payload.markdownPath;
    if (!relative) throw new Error('No stable Markdown mapping');
    const target = await safeMarkdownPath(this.root, relative, true);
    const old = await fs.readFile(target, 'utf8').catch((error) => {
      if (error.code === 'ENOENT') return '';
      throw error;
    });
    const now = old ? markdownFields(old, job.payload) : {};
    const baseline = job.mapping?.baseline ?? {};
    if (
      old &&
      Object.keys(baseline).some((k) => k in now && stableHash(now[k]) !== stableHash(baseline[k]))
    ) {
      throw new Error('Markdown changed since baseline; pull and reconcile before retrying');
    }
    const next = job.payload.deletedAt
      ? old.includes(`<!-- ym:tombstone ${job.payload.deletedAt} -->`)
        ? old
        : `${old}\n<!-- ym:tombstone ${job.payload.deletedAt} -->\n`
      : updateMarkdown(old, job.payload);
    if (old && (await fs.readFile(target, 'utf8')) !== old) {
      throw new Error('Markdown changed during write preparation');
    }
    await job.assertLease?.();
    const tmp = `${target}.ym-${job.id}.tmp`;
    await fs.writeFile(tmp, next, { flag: 'wx' });
    await fs.rename(tmp, target);
    return { externalId: job.payload.id, externalPath: relative };
  }
}
