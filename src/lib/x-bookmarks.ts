import { isLoopbackHost } from './platform/auth';

export type XBookmark = {
  id: string;
  url: string;
  author: string;
  handle: string;
  text: string;
  publishedAt: string | null;
  images: string[];
  hasVideo: boolean;
  quotedText: string;
  truncated: boolean;
  savedAt: string;
  sourceOrder: string | null;
  savedByAccounts?: string[];
};

export type BookmarkRun = {
  id: string;
  account: string;
  mode: 'full' | 'incremental';
  startedAt: string;
  updatedAt: string;
  status: 'running' | 'stopped' | 'error' | 'boundary' | 'complete';
  scanned: number;
  added: number;
  message: string;
  cursor: string | null;
};

export type BookmarkStore = {
  version: 1;
  account: string | null;
  accounts?: string[];
  syncAccount?: string;
  baselines?: Record<string, boolean>;
  baselineEstablished: boolean;
  items: XBookmark[];
  runs: BookmarkRun[];
  unavailable?: { id: string; url: string; reason: string; seenAt: string }[];
};

export const emptyBookmarkStore = (): BookmarkStore => ({
  version: 1,
  account: null,
  baselineEstablished: false,
  items: [],
  runs: [],
});

export function normalizeBookmark(value: unknown, now: string): XBookmark {
  if (!value || typeof value !== 'object') throw new Error('收藏格式不正确');
  const item = value as Record<string, unknown>;
  const url = new URL(String(item.url));
  const match = url.pathname.match(/^\/([A-Za-z0-9_]{1,15})\/status\/(\d{1,25})\/?$/);
  if (
    url.protocol !== 'https:' ||
    !['x.com', 'twitter.com'].includes(url.hostname) ||
    !match ||
    url.username ||
    url.password ||
    url.port
  ) {
    throw new Error('只接受 X 帖子的原链接');
  }
  if (item.id !== match[2]) throw new Error('帖子 ID 与原链接不一致');
  const str = (key: string, limit: number) =>
    typeof item[key] === 'string' ? item[key].slice(0, limit) : '';
  const images = Array.isArray(item.images)
    ? item.images
        .filter((image): image is string => {
          if (typeof image !== 'string') return false;
          try {
            const u = new URL(image);
            return (
              u.protocol === 'https:' &&
              u.hostname === 'pbs.twimg.com' &&
              !u.username &&
              !u.password &&
              !u.port
            );
          } catch {
            return false;
          }
        })
        .slice(0, 8)
    : [];
  return {
    id: match[2],
    url: `https://x.com/${match[1]}/status/${match[2]}`,
    author: str('author', 200) || match[1],
    handle: match[1],
    text: str('text', 100000),
    quotedText: str('quotedText', 30000),
    images,
    hasVideo: item.hasVideo === true,
    truncated: item.truncated === true,
    publishedAt:
      typeof item.publishedAt === 'string' && Number.isFinite(Date.parse(item.publishedAt))
        ? new Date(item.publishedAt).toISOString()
        : null,
    savedAt: now,
    sourceOrder:
      typeof item.sourceOrder === 'string' && /^\d{1,30}$/.test(item.sourceOrder)
        ? item.sourceOrder
        : null,
  };
}

// Server acknowledgement is the checkpoint. Retrying a batch never duplicates cards.
// The first synced account is bound automatically. Merging more accounts into the same
// library requires listing them in `xBookmarks.accounts` (yihuimind.config.ts).
function permittedAccounts(store: BookmarkStore, configured: readonly string[]) {
  const saved = store.accounts ?? (store.account ? [store.account] : []);
  const extra = configured
    .map((value) => value.trim().replace(/^@/, '').toLowerCase())
    .filter(Boolean);
  return [...new Set([...saved, ...extra])];
}

const accountError = (account: string) =>
  new Error(
    `当前账号 @${account} 未绑定到此收藏库；如需合并多个账号，请在 yihuimind.config.ts 的 xBookmarks.accounts 中添加`,
  );

export function applyBookmarkBatch(
  store: BookmarkStore,
  input: unknown,
  now = new Date().toISOString(),
  configuredAccounts: readonly string[] = [],
) {
  if (!input || typeof input !== 'object') throw new Error('同步格式不正确');
  const batch = input as Record<string, unknown>;
  if (typeof batch.account !== 'string' || !/^[A-Za-z0-9_]{1,15}$/.test(batch.account))
    throw new Error('无法识别当前 X 账号');
  const account = batch.account.toLowerCase();
  const permitted = permittedAccounts(store, configuredAccounts);
  if (permitted.length && !permitted.includes(account)) throw accountError(account);
  // Only accounts that have actually synced are recorded in the library.
  const mergedAccounts = [
    ...new Set([...(store.accounts ?? (store.account ? [store.account] : [])), account]),
  ];
  if (typeof batch.runId !== 'string' || !/^[a-zA-Z0-9-]{1,80}$/.test(batch.runId))
    throw new Error('同步 ID 不正确');
  if (!Array.isArray(batch.items) || batch.items.length > 100)
    throw new Error('每批最多 100 条收藏');
  if (!['running', 'stopped', 'error', 'boundary', 'complete'].includes(String(batch.status)))
    throw new Error('同步状态不正确');
  if (!['full', 'incremental'].includes(String(batch.mode))) throw new Error('同步模式不正确');
  const incoming = batch.items.map((item) => ({
    ...normalizeBookmark(item, now),
    savedByAccounts: [account],
  }));
  const missing = batch.unavailable ?? [];
  if (!Array.isArray(missing) || missing.length > 100) throw new Error('不可读收藏记录格式不正确');
  const unavailable = new Map((store.unavailable ?? []).map((item) => [item.id, item]));
  for (const value of missing) {
    if (!value || typeof value.id !== 'string' || !/^\d{1,25}$/.test(value.id))
      throw new Error('不可读收藏 ID 不正确');
    unavailable.set(value.id, {
      id: value.id,
      url: `https://x.com/i/web/status/${value.id}`,
      reason: typeof value.reason === 'string' ? value.reason.slice(0, 300) : 'X 未返回帖子内容',
      seenAt: now,
    });
  }
  for (const item of [...store.items, ...incoming]) unavailable.delete(item.id);
  const ids = new Set(store.items.map((item) => item.id));
  const additions = incoming.filter((item) => {
    if (ids.has(item.id)) return false;
    ids.add(item.id);
    return true;
  });
  const existingRun = store.runs.find((run) => run.id === batch.runId);
  const run: BookmarkRun = {
    id: batch.runId,
    account,
    mode: batch.mode as BookmarkRun['mode'],
    startedAt: existingRun?.startedAt ?? now,
    updatedAt: now,
    status: batch.status as BookmarkRun['status'],
    scanned: Math.max(
      existingRun?.scanned ?? 0,
      typeof batch.scanned === 'number' && Number.isSafeInteger(batch.scanned)
        ? Math.max(0, batch.scanned)
        : 0,
    ),
    added: (existingRun?.added ?? 0) + additions.length,
    message: typeof batch.message === 'string' ? batch.message.slice(0, 500) : '',
    cursor: typeof batch.cursor === 'string' ? batch.cursor.slice(0, 4000) : null,
  };
  // A full rescan may repair a previously truncated card, without changing its saved date.
  const repairs = new Map(
    incoming.filter((item) => !item.truncated).map((item) => [item.id, item]),
  );
  const incomingIds = new Set(incoming.map((item) => item.id));
  const items = store.items.map((item) => {
    const sources = item.savedByAccounts ?? (store.account ? [store.account] : []);
    const savedByAccounts = incomingIds.has(item.id)
      ? [...new Set([...sources, account])]
      : sources;
    const repaired =
      item.truncated && repairs.has(item.id)
        ? { ...repairs.get(item.id)!, savedAt: item.savedAt }
        : item;
    return { ...repaired, savedByAccounts };
  });
  const baselines = {
    ...(store.baselines ?? (store.account ? { [store.account]: store.baselineEstablished } : {})),
    [account]:
      (store.baselines?.[account] ?? (store.account === account && store.baselineEstablished)) ||
      run.status === 'complete',
  };
  return {
    store: {
      version: 1 as const,
      account: mergedAccounts.length === 1 ? account : null,
      accounts: mergedAccounts,
      syncAccount: account,
      baselines,
      baselineEstablished: mergedAccounts.every((value) => baselines[value]),
      items: [...additions, ...items],
      unavailable: [...unavailable.values()],
      runs: [run, ...store.runs.filter((r) => r.id !== run.id)].slice(0, 100),
    },
    added: additions.length,
    run,
  };
}

export function isLocalBookmarkRequest(request: Request) {
  const host = request.headers.get('host') ?? new URL(request.url).host;
  const forwarded = request.headers.get('x-forwarded-host');
  return (
    isLoopbackHost(host) &&
    (!forwarded || isLoopbackHost(forwarded)) &&
    !request.headers.has('cf-ray')
  );
}

export function isExtensionOrigin(origin: string | null) {
  return (
    !!origin &&
    (/^chrome-extension:\/\/[a-p]{32}$/.test(origin) ||
      /^moz-extension:\/\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        origin,
      ))
  );
}

export function bookmarkOriginAllowed(request: Request) {
  const origin = request.headers.get('origin');
  if (isExtensionOrigin(origin)) return true;
  // The loopback proxy (`pnpm dev`) verifies the extension, then rewrites its origin to this host.
  // Other local ports are separate web apps and must not be able to write here.
  const host = request.headers.get('host') ?? new URL(request.url).host;
  return !!origin && isLoopbackHost(host) && origin === `http://${host}`;
}

export function bookmarkCallerAllowed(request: Request) {
  if (request.headers.get('origin') !== null) return bookmarkOriginAllowed(request);
  // Privileged extension fetches can omit Origin. Ordinary cross-site pages cannot
  // send this non-safelisted header without a preflight, which still rejects them.
  return request.headers.get('x-ym-bookmarks') === '1';
}

export function bookmarkCheckpoint(
  store: BookmarkStore,
  requestedAccount: string | null = null,
  configuredAccounts: readonly string[] = [],
) {
  const accounts = permittedAccounts(store, configuredAccounts);
  const account =
    requestedAccount?.toLowerCase() ??
    store.syncAccount ??
    (accounts.length === 1 ? accounts[0] : null);
  if (account && accounts.length && !accounts.includes(account)) throw accountError(account);
  const runs = store.runs.filter((run) => run.account === account);
  const resumable: BookmarkRun[] = [];
  for (const run of runs) {
    if (run.status === 'complete' || run.status === 'boundary') break;
    resumable.push(run);
  }
  const items = account
    ? store.items.filter((item) =>
        (item.savedByAccounts ?? (store.account ? [store.account] : [])).includes(account),
      )
    : store.items;
  return {
    account,
    accounts,
    ids: items.map((item) => item.id),
    baseline: account
      ? (store.baselines?.[account] ?? (store.account === account && store.baselineEstablished))
      : false,
    count: store.items.length,
    resumeCursor: resumable.find((run) => run.cursor)?.cursor ?? null,
  };
}
