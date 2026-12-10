import { randomUUID } from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

export type InboxSignalItem = {
  id: string;
  postUrl: string;
  product: string;
  priority: 'P0' | 'P1' | 'P2';
  author: string;
  postedAt: string;
  summary: string;
  ideaForUs?: string;
  draftReply?: string | null;
  isNewToday?: boolean;
  triageStatus: 'pending' | 'replied' | 'ignored';
  views?: number | null;
  likes?: number | null;
  replies?: number | null;
};

export type InboxActionItem = {
  actionId: string;
  priority: string;
  product: string;
  category: string;
  title: string;
  evidence: string;
  prescription: string;
  humanStatus: string;
  createdAt: string;
};

export type InboxThreadItem = {
  threadId: string;
  title: string;
  url?: string;
  dispatchedAt: string;
  category?: string;
  status: string;
  summary?: string;
};

export type InboxDraftItem = {
  draftId: string;
  date: string;
  time: string;
  title: string;
  account: string;
  platforms: string[];
  language: string;
  contentType?: string;
  notes?: string;
  assetType: string;
  assetUrl: string;
  assetDurationSec?: number | null;
  bodyContent: string;
  commentContent: string;
  zhTitle?: string;
  zhBody?: string;
  reviewStatus: 'pending' | 'approved' | 'skipped';
};

export type InboxSnapshot = {
  syncedAt: string | null;
  p0Signals: InboxSignalItem[];
  p1Signals: InboxSignalItem[];
  actions: InboxActionItem[];
  drafts: InboxDraftItem[];
  activeThreads: InboxThreadItem[];
  counts: {
    pendingP0: number;
    pendingActions: number;
    pendingDrafts: number;
    activeThreads: number;
    totalActionable: number;
  };
};

import { yihuimindConfig } from './config';

const rootDir = () => path.resolve(/* turbopackIgnore: true */ process.cwd());
const digestPath = () => path.join(rootDir(), 'src/data/inbox/signals.json');
const optStatePath = () => path.join(rootDir(), 'src/data/inbox/actions.json');
const draftQueuePath = () => path.join(rootDir(), 'src/data/inbox/drafts.json');
const threadsPath = () => path.join(rootDir(), 'src/data/inbox/threads.json');

let cachedStamp = '';
let cachedSnapshot: InboxSnapshot | null = null;

function fileSig(p: string): string {
  try {
    const st = fsSync.statSync(p);
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return '0:0';
  }
}

async function acquireFileLock(lockDir: string, timeoutMs = 10_000): Promise<() => Promise<void>> {
  const start = Date.now();
  while (true) {
    try {
      await fs.mkdir(lockDir);
      return async () => {
        await fs.rm(lockDir, { recursive: true, force: true }).catch(() => {});
      };
    } catch (err: any) {
      if (err?.code !== 'EEXIST') throw err;
      try {
        const st = await fs.stat(lockDir);
        if (Date.now() - st.mtimeMs > 45_000) {
          await fs.rm(lockDir, { recursive: true, force: true });
          continue;
        }
      } catch {
        // ignore race
      }
      if (Date.now() - start > timeoutMs) throw new Error('等待文件锁超时，请稍后重试');
      await new Promise((r) => setTimeout(r, 60));
    }
  }
}

async function atomicWriteJson(targetPath: string, data: unknown) {
  const tmp = `${targetPath}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
  const handle = await fs.open(tmp, 'wx', 0o644);
  try {
    await handle.writeFile(`${JSON.stringify(data, null, 2)}\n`, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  await fs.rename(tmp, targetPath);
  cachedStamp = '';
}

function mapRawSignal(
  raw: Record<string, any>,
  fallbackPriority: 'P0' | 'P1' = 'P0',
): InboxSignalItem {
  const st = String(raw.triageStatus ?? 'pending');
  const triageStatus: InboxSignalItem['triageStatus'] =
    st === 'replied' || st === 'done'
      ? 'replied'
      : st === 'ignored' || st === 'dismissed'
        ? 'ignored'
        : 'pending';
  const defaultProduct = yihuimindConfig.dashboard.projects[0]?.label ?? yihuimindConfig.brand.name;
  return {
    id: String(raw.id ?? ''),
    postUrl: String(raw.post_url ?? raw.postUrl ?? ''),
    product: String(raw.product ?? defaultProduct).trim() || defaultProduct,
    priority: raw.priority === 'P1' ? 'P1' : raw.priority === 'P2' ? 'P2' : fallbackPriority,
    author: String(raw.author ?? ''),
    postedAt: String(raw.posted_at ?? raw.collected_at ?? ''),
    summary: String(raw.summary_zh ?? raw.summary ?? '').trim(),
    ideaForUs: raw.idea_for_us ? String(raw.idea_for_us).trim() : undefined,
    draftReply: raw.draftReply ?? raw.reply_draft ?? null,
    isNewToday: Boolean(raw.isNewToday),
    triageStatus,
    views: typeof raw.metrics?.views === 'number' ? raw.metrics.views : null,
    likes: typeof raw.metrics?.likes === 'number' ? raw.metrics.likes : null,
    replies: typeof raw.metrics?.replies === 'number' ? raw.metrics.replies : null,
  };
}

function parseMarkdownLink(linkStr?: string): string | undefined {
  if (!linkStr) return undefined;
  const m = linkStr.match(/\(([^)]+)\)\s*$/);
  return m
    ? m[1]
    : linkStr.startsWith('t3-thread://') || linkStr.startsWith('http')
      ? linkStr
      : undefined;
}

export async function readInboxSnapshot(): Promise<InboxSnapshot> {
  const pDigest = digestPath();
  const pOpt = optStatePath();
  const pDrafts = draftQueuePath();
  const pThreads = threadsPath();
  const stamp = `${fileSig(pDigest)}|${fileSig(pOpt)}|${fileSig(pDrafts)}|${fileSig(pThreads)}`;
  if (cachedSnapshot && cachedStamp === stamp) {
    return cachedSnapshot;
  }

  const [digestRaw, optRaw, draftsRaw, threadsRaw] = await Promise.all([
    fs
      .readFile(pDigest, 'utf8')
      .then((s) => JSON.parse(s))
      .catch(() => ({})),
    fs
      .readFile(pOpt, 'utf8')
      .then((s) => JSON.parse(s))
      .catch(() => ({})),
    fs
      .readFile(pDrafts, 'utf8')
      .then((s) => JSON.parse(s))
      .catch(() => ({})),
    fs
      .readFile(pThreads, 'utf8')
      .then((s) => JSON.parse(s))
      .catch(() => ({})),
  ]);

  const p0Signals: InboxSignalItem[] = Array.isArray(digestRaw.p0Alerts)
    ? digestRaw.p0Alerts.map((r: any) => mapRawSignal(r, 'P0'))
    : [];

  const p1Signals: InboxSignalItem[] = Array.isArray(digestRaw.p1Hooks)
    ? digestRaw.p1Hooks.slice(0, 24).map((r: any) => mapRawSignal(r, 'P1'))
    : [];

  const actions: InboxActionItem[] = Array.isArray(optRaw.optimizationActions)
    ? optRaw.optimizationActions.map((a: any) => ({
        actionId: String(a.actionId ?? ''),
        priority: String(a.priority ?? 'P1'),
        product: String(
          a.product ?? yihuimindConfig.dashboard.projects[0]?.label ?? yihuimindConfig.brand.name,
        ),
        category: String(a.category ?? '增长动作'),
        title: String(a.title ?? '').trim(),
        evidence: String(a.evidence ?? '').trim(),
        prescription: String(a.prescription ?? '').trim(),
        humanStatus: String(a.humanStatus ?? '待拍板'),
        createdAt: String(a.createdAt ?? ''),
      }))
    : [];

  const drafts: InboxDraftItem[] = Array.isArray(draftsRaw.drafts)
    ? draftsRaw.drafts.map((d: any) => {
        const rev = String(d.reviewStatus ?? '');
        const statusStr = String(d.status ?? '');
        const reviewStatus: InboxDraftItem['reviewStatus'] =
          rev === 'approved' || /已批准|已定时|已发布/.test(statusStr)
            ? 'approved'
            : rev === 'skipped' || /取消|跳过/.test(statusStr)
              ? 'skipped'
              : 'pending';
        return {
          draftId: String(d.draftId ?? ''),
          date: String(d.date ?? ''),
          time: String(d.time ?? '20:00'),
          title: String(d.title ?? '').trim(),
          account: String(d.account ?? '').trim(),
          platforms: Array.isArray(d.platforms) ? d.platforms.map(String) : [],
          language: String(d.language ?? ''),
          contentType: d.content_type ? String(d.content_type) : undefined,
          notes: d.notes ? String(d.notes) : undefined,
          assetType: String(d.assetType ?? 'video'),
          assetUrl: String(d.local_asset_path ?? ''),
          assetDurationSec: typeof d.assetDurationSec === 'number' ? d.assetDurationSec : null,
          bodyContent: String(d.bodyContent ?? ''),
          commentContent: String(d.commentContent ?? ''),
          zhTitle: d.zhTranslation?.title ? String(d.zhTranslation.title).trim() : undefined,
          zhBody: d.zhTranslation?.bodyContent
            ? String(d.zhTranslation.bodyContent).trim()
            : undefined,
          reviewStatus,
        };
      })
    : [];

  const activeThreads: InboxThreadItem[] = Array.isArray(threadsRaw.threads)
    ? threadsRaw.threads
        .filter((t: any) => t && t.status && t.status !== 'settled' && t.status !== 'archived')
        .reverse()
        .map((t: any) => ({
          threadId: String(t.threadId ?? ''),
          title: String(t.title ?? '独立线程'),
          url: parseMarkdownLink(t.link),
          dispatchedAt: String(t.dispatchedAt ?? ''),
          category: t.category ? String(t.category) : undefined,
          status: String(t.status ?? 'active'),
          summary: t.summary ? String(t.summary) : undefined,
        }))
    : [];

  const pendingP0 = p0Signals.filter((s) => s.triageStatus === 'pending').length;
  const pendingActions = actions.filter((a) => a.humanStatus === '待拍板').length;
  const pendingDrafts = drafts.filter((d) => d.reviewStatus === 'pending').length;

  const snapshot: InboxSnapshot = {
    syncedAt: digestRaw.syncedAt ?? optRaw.updatedAt ?? draftsRaw.generatedAt ?? null,
    p0Signals,
    p1Signals,
    actions,
    drafts,
    activeThreads,
    counts: {
      pendingP0,
      pendingActions,
      pendingDrafts,
      activeThreads: activeThreads.length,
      totalActionable: pendingP0 + pendingActions,
    },
  };

  cachedStamp = stamp;
  cachedSnapshot = snapshot;
  return snapshot;
}

export async function updateSignalTriage(
  signalId: string,
  status: 'pending' | 'replied' | 'ignored',
): Promise<InboxSnapshot> {
  const target = digestPath();
  const lock = path.join(path.dirname(target), '.inbox-digest.lock');
  const release = await acquireFileLock(lock);
  try {
    const raw = JSON.parse(await fs.readFile(target, 'utf8'));
    let matched = false;
    for (const key of ['p0Alerts', 'p1Hooks', 'signals']) {
      if (!Array.isArray(raw[key])) continue;
      for (const item of raw[key]) {
        if (String(item?.id) === signalId) {
          item.triageStatus = status;
          item.triagedAt = new Date().toISOString();
          matched = true;
        }
      }
    }
    if (!matched) throw new Error(`未找到信号 ID: ${signalId}`);
    await atomicWriteJson(target, raw);
  } finally {
    await release();
  }
  return readInboxSnapshot();
}

export async function updateOptimizationDecision(
  actionId: string,
  decision: 'approved' | 'skipped' | 'pending',
): Promise<{ action: InboxActionItem; snapshot: InboxSnapshot }> {
  const target = optStatePath();
  const lock = path.join(path.dirname(target), '.inbox-opt.lock');
  const release = await acquireFileLock(lock);
  let updatedAction: InboxActionItem | undefined;
  try {
    const raw = JSON.parse(await fs.readFile(target, 'utf8'));
    if (!Array.isArray(raw.optimizationActions)) {
      throw new Error('优化动作列表不存在');
    }
    const labelMap: Record<typeof decision, string> = {
      approved: '已拍板',
      skipped: '已暂缓',
      pending: '待拍板',
    };
    for (const item of raw.optimizationActions) {
      if (String(item?.actionId) === actionId) {
        item.humanStatus = labelMap[decision];
        item.decidedAt = new Date().toISOString();
        updatedAction = {
          actionId: String(item.actionId),
          priority: String(item.priority ?? 'P1'),
          product: String(
            item.product ??
              yihuimindConfig.dashboard.projects[0]?.label ??
              yihuimindConfig.brand.name,
          ),
          category: String(item.category ?? '增长动作'),
          title: String(item.title ?? ''),
          evidence: String(item.evidence ?? ''),
          prescription: String(item.prescription ?? ''),
          humanStatus: item.humanStatus,
          createdAt: String(item.createdAt ?? ''),
        };
      }
    }
    if (!updatedAction) throw new Error(`未找到优化动作: ${actionId}`);
    await atomicWriteJson(target, raw);
  } finally {
    await release();
  }
  return { action: updatedAction!, snapshot: await readInboxSnapshot() };
}

export async function updateDraftReview(
  draftId: string,
  decision: 'approved' | 'skipped' | 'pending',
): Promise<{ draft: InboxDraftItem; snapshot: InboxSnapshot }> {
  const target = draftQueuePath();
  const lock = path.join(path.dirname(target), '.inbox-drafts.lock');
  const release = await acquireFileLock(lock);
  let matchedDraft: any;
  try {
    const raw = JSON.parse(await fs.readFile(target, 'utf8'));
    if (!Array.isArray(raw.drafts)) throw new Error('社媒草稿队列不存在');
    for (const d of raw.drafts) {
      if (String(d?.draftId) === draftId) {
        d.reviewStatus = decision;
        d.status =
          decision === 'approved' ? '已批准' : decision === 'skipped' ? '已取消' : '制作 / 撰写中';
        d.reviewedAt = new Date().toISOString();
        matchedDraft = d;
      }
    }
    if (!matchedDraft) throw new Error(`未找到草稿: ${draftId}`);
    await atomicWriteJson(target, raw);
  } finally {
    await release();
  }
  const snapshot = await readInboxSnapshot();
  const draft = snapshot.drafts.find((x) => x.draftId === draftId)!;
  return { draft, snapshot };
}
