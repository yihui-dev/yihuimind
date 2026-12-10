import { getWorkspaceTimezone } from '@/lib/config';
import { getWriteGeneration, service, stableHash, type Actor } from '@/lib/platform/service';
import { serverActor } from '@/lib/platform/http';

export type MarketingScheduleAttachment = {
  name?: string;
  type?: string;
  url?: string;
};

export type MarketingScheduleRecord = {
  recordId: string;
  record_id?: string;
  title: string;
  scheduledAt: number | null;
  scheduled_at?: string;
  scheduledIso?: string | null;
  scheduled_iso?: string | null;
  date?: string | null;
  time?: string | null;
  platforms: string[];
  language?: string;
  account?: string;
  contentType?: string;
  content_type?: string;
  status?: string;
  bodyContent?: string;
  main_content?: string;
  commentContent?: string;
  comment_content?: string;
  localAssetPath?: string;
  local_asset_path?: string;
  attachments?: MarketingScheduleAttachment[];
  publishedUrl?: string;
  published_url?: string;
  notes?: string;
  docUrl?: string;
  doc_url?: string;
  markdownPath?: string;
  markdown_path?: string;
};

export type MarketingScheduleDataset = {
  schemaVersion?: number;
  binding?: Record<string, unknown>;
  syncedAt?: string;
  recordsCount?: number;
  totalCount?: number;
  lastSyncSummary?: Record<string, unknown>;
  records: MarketingScheduleRecord[];
};

/** Preserve the embedded board contract without losing independent delivery dates or states. */
export function marketingScheduleFromPosts(
  posts: Record<string, any>[],
): MarketingScheduleRecord[] {
  const records: MarketingScheduleRecord[] = [];
  const labels: Record<string, string> = {
    draft: '选题 / 待撰写',
    pending_review: '待审核',
    approved: '待定时 / 待发布',
    scheduled: '已定时',
    published: '已发布',
    cancelled: '已取消',
    failed: '失败',
  };
  const platformLabel = (value: string) =>
    /^x(?:$|\s|\()/i.test(value) || /twitter/i.test(value)
      ? 'X (Twitter)'
      : /youtube/i.test(value)
        ? 'YouTube'
        : /^threads$/i.test(value)
          ? 'Threads'
          : /^instagram$/i.test(value)
            ? 'Instagram'
            : /^tiktok$/i.test(value)
              ? 'TikTok'
              : /^facebook$/i.test(value)
                ? 'Facebook'
                : value;
  for (const post of posts) {
    const legacy = { ...(post.metadata?.rawRecord ?? {}), ...(post.metadata ?? {}) };
    const groups = new Map<string, { record: MarketingScheduleRecord; deliveryIds: string[] }>();
    const deliveries = post.deliveries?.length ? post.deliveries : [null];
    for (const delivery of deliveries) {
      const scheduledIso = delivery?.scheduledAt ?? null;
      const stamp = scheduledIso ? new Date(scheduledIso).getTime() : null;
      const language = delivery?.language ?? post.language ?? '';
      const account = delivery?.account ?? legacy.account ?? '';
      const status = labels[delivery?.status ?? post.status] ?? delivery?.status ?? post.status;
      const comment =
        delivery?.linkMode === 'bio' ? '' : (delivery?.commentContent ?? post.commentContent ?? '');
      const publishedUrl = delivery?.publishedUrl ?? '';
      const key = stableHash({ scheduledIso, language, account, status, comment, publishedUrl });
      const platform = delivery ? platformLabel(String(delivery.platform)) : '';
      const existing = groups.get(key);
      if (existing) {
        if (platform && !existing.record.platforms.includes(platform))
          existing.record.platforms.push(platform);
        if (delivery) existing.deliveryIds.push(delivery.id);
        continue;
      }
      const localParts =
        Number.isFinite(stamp) && stamp !== null
          ? Object.fromEntries(
              new Intl.DateTimeFormat('en-CA', {
                timeZone: getWorkspaceTimezone(),
                year: 'numeric',
                month: '2-digit',
                day: '2-digit',
                hour: '2-digit',
                minute: '2-digit',
                hourCycle: 'h23',
              })
                .formatToParts(stamp)
                .map((part) => [part.type, part.value]),
            )
          : null;
      const date = localParts ? `${localParts.year}-${localParts.month}-${localParts.day}` : null;
      const time = localParts ? `${localParts.hour}:${localParts.minute}` : null;
      const legacyLocalAssets = String(legacy.localAssetPath ?? legacy.local_asset_path ?? '')
        .split('\n')
        .filter((line) => line.trim() && !/^https?:\/\//.test(line.trim()))
        .join('\n');
      const localAssetPath = post.assetUrls?.length ? post.assetUrls.join('\n') : legacyLocalAssets;
      const docUrl = post.docUrl ?? legacy.docUrl ?? legacy.doc_url ?? post.href;
      const contentType = legacy.contentType ?? legacy.content_type ?? '';
      const record: MarketingScheduleRecord = {
        recordId: delivery?.id ?? post.id,
        record_id: delivery?.id ?? post.id,
        title: post.title,
        scheduledAt: Number.isFinite(stamp) ? stamp : null,
        scheduledIso,
        scheduled_iso: scheduledIso,
        scheduled_at: date && time ? `${date} ${time}` : '',
        date,
        time,
        platforms: platform ? [platform] : [],
        language,
        account,
        status,
        contentType,
        content_type: contentType,
        bodyContent: post.body,
        main_content: post.body,
        commentContent: comment,
        comment_content: comment,
        localAssetPath,
        local_asset_path: localAssetPath,
        attachments: Array.isArray(legacy.attachments) ? legacy.attachments : [],
        publishedUrl,
        published_url: publishedUrl,
        notes: legacy.notes ?? '',
        docUrl,
        doc_url: docUrl,
        markdownPath: post.markdownPath,
        markdown_path: post.markdownPath,
      };
      groups.set(key, { record, deliveryIds: delivery ? [delivery.id] : [] });
    }
    for (const { record } of groups.values()) {
      if (groups.size === 1) record.recordId = record.record_id = post.id;
      records.push(record);
    }
  }
  return records;
}

let scheduleCache: { at: number; gen: number; value: MarketingScheduleDataset } | null = null;

/** PostgreSQL remains the runtime source; a failed read never substitutes demo or bundled data. */
export async function readMarketingScheduleDataset(
  authorizedActor?: Actor,
): Promise<MarketingScheduleDataset> {
  const gen = getWriteGeneration();
  if (scheduleCache && Date.now() - scheduleCache.at < 4_000 && scheduleCache.gen === gen) {
    return scheduleCache.value;
  }
  const actor = authorizedActor ?? (await serverActor());
  const posts: Record<string, any>[] = [];
  let page = 1;
  let total = Infinity;
  while (posts.length < total) {
    const result = await service('list_marketing_posts', { page, pageSize: 1000 }, actor);
    total = result.total;
    if (!result.items.length && posts.length < total)
      throw new Error('Incomplete marketing schedule pagination');
    posts.push(...result.items);
    page++;
  }
  const records = marketingScheduleFromPosts(posts);
  const dataset: MarketingScheduleDataset = {
    schemaVersion: 2,
    records,
    recordsCount: records.length,
    totalCount: records.length,
    syncedAt: new Date().toISOString(),
  };
  scheduleCache = { at: Date.now(), gen, value: dataset };
  return dataset;
}
