import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { yihuimindConfig } from './config';
import { applyBookmarkBatch, emptyBookmarkStore, type BookmarkStore } from './x-bookmarks';

// Bookmarks are personal data: they live in the Git-ignored .yihuimind-data folder so a
// public fork never publishes them by accident.
export const bookmarkDataPath = path.join(
  /* turbopackIgnore: true */ process.cwd(),
  '.yihuimind-data/x-bookmarks.json',
);

const STALE_LOCK_MS = 60_000;

export const configuredBookmarkAccounts = () => yihuimindConfig.xBookmarks?.accounts ?? [];

type CachedBookmarkEntry = {
  mtimeMs: number;
  size: number;
  store: BookmarkStore;
  preview: {
    total: number;
    accounts: NonNullable<BookmarkStore['accounts']>;
    runs: BookmarkStore['runs'];
    unavailableCount: number;
    previewItems: BookmarkStore['items'];
  };
};

const cacheByFile = new Map<string, CachedBookmarkEntry>();

function buildPreview(store: BookmarkStore): CachedBookmarkEntry['preview'] {
  const accounts =
    store.accounts && store.accounts.length > 0
      ? store.accounts
      : store.account
        ? [store.account]
        : [];
  const sorted = [...store.items].sort((a, b) => {
    if (a.sourceOrder && b.sourceOrder) {
      return (
        b.sourceOrder.length - a.sourceOrder.length || b.sourceOrder.localeCompare(a.sourceOrder)
      );
    }
    return b.savedAt.localeCompare(a.savedAt);
  });
  return {
    total: store.items.length,
    accounts,
    runs: store.runs.slice(0, 15),
    unavailableCount: store.unavailable?.length ?? 0,
    previewItems: sorted.slice(0, 36),
  };
}

async function loadCachedEntry(file = bookmarkDataPath): Promise<CachedBookmarkEntry> {
  const resolved = path.resolve(file);
  const st = await stat(resolved).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT') return null;
    throw error;
  });
  if (!st) {
    // Nothing synced yet.
    const store = emptyBookmarkStore();
    return { mtimeMs: 0, size: 0, store, preview: buildPreview(store) };
  }
  const hit = cacheByFile.get(resolved);
  if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) {
    return hit;
  }
  const value = JSON.parse(await readFile(resolved, 'utf8'));
  if (value.version !== 1 || !Array.isArray(value.items) || !Array.isArray(value.runs)) {
    throw new Error('收藏数据损坏，请先检查备份');
  }
  const store = value as BookmarkStore;
  const entry: CachedBookmarkEntry = {
    mtimeMs: st.mtimeMs,
    size: st.size,
    store,
    preview: buildPreview(store),
  };
  cacheByFile.set(resolved, entry);
  return entry;
}

export async function readBookmarkStore(file = bookmarkDataPath): Promise<BookmarkStore> {
  return (await loadCachedEntry(file)).store;
}

export async function readBookmarkInitialPreview(file = bookmarkDataPath) {
  return (await loadCachedEntry(file)).preview;
}

async function acquireLock(lockDir: string) {
  try {
    await mkdir(lockDir);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
    // A crash mid-write can leave the lock behind; a real write takes well under a minute.
    const age = await stat(lockDir).then(
      (st) => Date.now() - st.mtimeMs,
      () => 0,
    );
    if (age < STALE_LOCK_MS) throw error;
    await rm(lockDir, { recursive: true, force: true });
    await mkdir(lockDir);
  }
}

export async function saveBookmarkBatch(
  input: unknown,
  file = bookmarkDataPath,
  accounts: readonly string[] = configuredBookmarkAccounts(),
) {
  // Exclusive file lock also protects overlapping Next.js workers/retries.
  const resolved = path.resolve(file);
  const lockDir = path.join(path.dirname(resolved), '.x-bookmarks-lock');
  await mkdir(path.dirname(resolved), { recursive: true });
  await acquireLock(lockDir);
  const temporary = `${resolved}.${randomUUID()}.tmp`;
  try {
    const result = applyBookmarkBatch(
      await readBookmarkStore(resolved),
      input,
      new Date().toISOString(),
      accounts,
    );
    const handle = await open(temporary, 'wx', 0o600);
    try {
      await handle.writeFile(`${JSON.stringify(result.store, null, 2)}\n`);
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(temporary, resolved);
    const st = await stat(resolved);
    cacheByFile.set(resolved, {
      mtimeMs: st.mtimeMs,
      size: st.size,
      store: result.store,
      preview: buildPreview(result.store),
    });
    return result;
  } finally {
    await rm(temporary, { force: true }).catch(() => {});
    await rm(lockDir, { recursive: true, force: true }).catch(() => {});
  }
}
