import { getWorkspaceTimezone } from '@/lib/config';

export type Delivery = {
  id: string;
  platform: string;
  account?: string;
  language?: string;
  scheduledAt: string | null;
  status: string;
  version: number;
  nativeScheduled?: boolean;
  platformSyncStatus?: string;
  syncStatus?: string;
  linkMode?: string;
  commentContent?: string;
  publishedUrl?: string;
};
export type MarketingPost = {
  id: string;
  title: string;
  body: string;
  commentContent?: string;
  projectId?: string;
  language?: string;
  status: string;
  version: number;
  updatedAt?: string;
  syncStatus?: string;
  assetUrl?: string;
  assetUrls?: string[];
  markdownPath?: string;
  docUrl?: string;
  deliveries: Delivery[];
};
export type MarketingFilters = {
  week: string;
  view: string;
  project: string;
  status: string;
  query: string;
  syncFilter: string;
};
export const dateKey = (date: Date) =>
  new Intl.DateTimeFormat('en-CA', {
    timeZone: getWorkspaceTimezone(),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
export const shanghaiDay = (value: string | null) => (value ? dateKey(new Date(value)) : '');
export const timeLabel = (value: string | null) =>
  value
    ? new Intl.DateTimeFormat('zh-CN', {
        timeZone: getWorkspaceTimezone(),
        hour: '2-digit',
        minute: '2-digit',
        hourCycle: 'h23',
      }).format(new Date(value))
    : '未排期';
export function weekStart(value: string) {
  const date = new Date(`${value}T12:00:00+08:00`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return dateKey(date);
}
export const addDay = (value: string, amount: number) =>
  dateKey(new Date(new Date(`${value}T12:00:00+08:00`).getTime() + amount * 86400000));
export const localInput = (value: string | null) =>
  value ? `${shanghaiDay(value)}T${timeLabel(value)}` : '';
function validDate(value: string | null): value is string {
  if (!value || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00+08:00`);
  return Number.isFinite(date.getTime()) && dateKey(date) === value;
}
export function parseMarketingFilters(params: URLSearchParams, now = new Date()): MarketingFilters {
  const week = params.get('week');
  return {
    week: weekStart(validDate(week) ? week : dateKey(now)),
    view: params.get('view') === 'list' ? 'list' : 'week',
    project: params.get('project') ?? '',
    status: params.get('status') ?? '',
    query: params.get('q') ?? '',
    syncFilter: ['errors', 'pending', 'platform'].includes(params.get('sync') ?? '')
      ? params.get('sync')!
      : '',
  };
}
export function serializeMarketingFilters(filters: MarketingFilters, postId = '') {
  const params = new URLSearchParams();
  params.set('week', filters.week);
  if (filters.view === 'list') params.set('view', 'list');
  if (filters.project) params.set('project', filters.project);
  if (filters.status) params.set('status', filters.status);
  if (filters.query) params.set('q', filters.query);
  if (filters.syncFilter) params.set('sync', filters.syncFilter);
  if (postId) params.set('post', postId);
  return params;
}
export function filterMarketingPosts(posts: MarketingPost[], filters: MarketingFilters) {
  return posts.filter(
    (post) =>
      (!filters.syncFilter ||
        (filters.syncFilter === 'errors'
          ? ['failed', 'conflict'].includes(post.syncStatus ?? '') ||
            post.deliveries.some((item) => item.platformSyncStatus === 'failed')
          : filters.syncFilter === 'platform'
            ? post.deliveries.some((item) => item.platformSyncStatus === 'pending')
            : post.syncStatus === 'pending')) &&
      (!filters.project || post.projectId === filters.project) &&
      (!filters.status ||
        post.status === filters.status ||
        post.deliveries.some((item) => item.status === filters.status)) &&
      (!filters.query ||
        `${post.title} ${post.body}`
          .toLocaleLowerCase()
          .includes(filters.query.toLocaleLowerCase())),
  );
}
/** Preserve unchanged platform publication state and every unedited asset. */
export function buildPostPatch(
  post: MarketingPost,
  draft: MarketingPost,
  deliveries: Delivery[],
  idempotencyKey: string,
) {
  const input: Record<string, unknown> = {
    id: post.id,
    expectedVersion: post.version,
    idempotencyKey,
  };
  if (draft.title !== post.title) input.title = draft.title;
  if (draft.body !== post.body) input.body = draft.body;
  if (draft.status !== post.status) input.status = draft.status;
  if (draft.assetUrl !== post.assetUrl)
    input.assetUrls = draft.assetUrl
      ? [draft.assetUrl, ...(post.assetUrls ?? []).slice(1)]
      : (post.assetUrls ?? []).slice(1);
  const changes = deliveries.flatMap((item) => {
    const before = post.deliveries.find((entry) => entry.id === item.id);
    if (!before) throw new Error('投放记录已变化，请刷新后重试');
    const change: Record<string, unknown> = { id: item.id, expectedVersion: before.version };
    for (const key of ['scheduledAt', 'status', 'commentContent'] as const)
      if (item[key] !== before[key]) change[key] = item[key];
    return Object.keys(change).length > 2 ? [change] : [];
  });
  if (changes.length) input.deliveries = changes;
  return input;
}
