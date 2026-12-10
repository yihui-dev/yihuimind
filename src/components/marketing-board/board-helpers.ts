import { getWorkspaceTimezone, yihuimindConfig } from '@/lib/config';
import {
  type AccountMeta,
  type BoardRecord,
  getAccountMeta,
  type NormalizedStatus,
} from './board-constants';

export type BoardView = 'day' | 'week' | 'month' | 'kanban';
export type DayScope = 'day' | 'after';
export type DayDisplayMode = 'grouped' | 'cards';

export type ResolvedMediaItem = {
  path: string;
  name: string;
  type: 'video' | 'image';
  isRemote: boolean;
  streamUrl: string;
  posterUrl: string;
};

export type RevealTarget = {
  path: string;
  label: string;
  fileName: string;
};

export type LangBadgeInfo = {
  short: string;
  label: string;
  order: number;
};

export type MediaVariant = {
  idx: number;
  items: ResolvedMediaItem[];
  fileName: string;
  ratioHint: string;
  tabLabel: string;
};

export type TopicGroup = {
  key: string;
  indexStr: string;
  label: string;
  count: number;
  counts: Record<NormalizedStatus, number>;
  langs: string[];
  mediaKind: string;
  timeWindow: string;
  records: BoardRecord[];
  variants: MediaVariant[];
  recordVariantIndex: Map<string, number>;
};

export type LanguageLane = {
  info: LangBadgeInfo;
  records: BoardRecord[];
  accounts: Array<[string, AccountMeta]>;
};

function getWorkspacePartsFormatter() {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: getWorkspaceTimezone(),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
}

function getShanghaiParts(msOrDate: number | Date): Record<string, string> {
  const map: Record<string, string> = {};
  const d = msOrDate instanceof Date ? msOrDate : new Date(msOrDate);
  for (const part of getWorkspacePartsFormatter().formatToParts(d)) {
    if (part.type !== 'literal') {
      map[part.type] = part.value;
    }
  }
  return map;
}

export function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

export function toDateStr(msOrDate: number | Date): string {
  const parts = getShanghaiParts(msOrDate);
  return `${parts.year}-${parts.month}-${parts.day}`;
}

export function toTimeStr(ms?: number | null): string {
  if (!ms) return '--:--';
  const parts = getShanghaiParts(ms);
  return `${parts.hour}:${parts.minute}`;
}

export function getWeekdayCn(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  return ['周日', '周一', '周二', '周三', '周四', '周五', '周六'][utc.getUTCDay()];
}

export function formatShortChineseMonthDay(dateStr: string): string {
  const [, m, d] = dateStr.split('-').map(Number);
  if (!m || !d) return dateStr;
  return `${m}月${d}日`;
}

export function shiftDateStr(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d + days));
  return `${utc.getUTCFullYear()}-${pad2(utc.getUTCMonth() + 1)}-${pad2(utc.getUTCDate())}`;
}

export function shiftMonthStr(dateStr: string, months: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const maxDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  const clampedDay = Math.min(d, maxDay);
  return `${target.getUTCFullYear()}-${pad2(target.getUTCMonth() + 1)}-${pad2(clampedDay)}`;
}

export function getMondayStr(dateStr: string): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const utc = new Date(Date.UTC(y, m - 1, d));
  const day = utc.getUTCDay();
  const diff = day === 0 ? -6 : 1 - day;
  utc.setUTCDate(utc.getUTCDate() + diff);
  return `${utc.getUTCFullYear()}-${pad2(utc.getUTCMonth() + 1)}-${pad2(utc.getUTCDate())}`;
}

export function normalizeStatus(rawStatus?: string): NormalizedStatus {
  const s = String(rawStatus || '').trim();
  if (s === '已发布' || s === '发布完' || s === '已定时') return '发布完';
  if (s === '待定时 / 待发布' || s === '待发布') return '待发布';
  return '编写中';
}

export function getStatusDotColor(status?: string): 'emerald' | 'blue' | 'amber' {
  const norm = normalizeStatus(status);
  if (norm === '发布完') return 'emerald';
  if (norm === '待发布') return 'blue';
  return 'amber';
}

export function getStatusBadgeVariant(status?: string): 'success' | 'info' | 'warning' {
  const norm = normalizeStatus(status);
  if (norm === '发布完') return 'success';
  if (norm === '待发布') return 'info';
  return 'warning';
}

export function getStatusDisplayLabel(rec: BoardRecord): string {
  const normStatus = normalizeStatus(rec.status);
  const isScheduledTimer =
    normStatus === '发布完' &&
    ((rec.notes || '').includes('将于') ||
      (rec.notes || '').includes('已定时') ||
      rec.status === '已定时');
  if (isScheduledTimer) return '已定时';
  return normStatus === '发布完' ? '已发布' : normStatus;
}

export function extractDocPathOrUrl(rec: BoardRecord): string {
  let docPath = rec.docUrl || rec.doc_url || '';
  if (!docPath) {
    const notes = String(rec.notes || '');
    const m = notes.match(/原文档[：:]\s*(\/docs\/[^\s｜|]+)/);
    if (m) docPath = m[1];
  }
  if (!docPath && (rec.record_id || rec.recordId)) {
    const datePart =
      rec.date || (rec.scheduled_at ? String(rec.scheduled_at).slice(0, 10) : 'unscheduled');
    const timePart = (
      rec.time || (rec.scheduled_at ? String(rec.scheduled_at).slice(11, 16) : '0000')
    ).replace(':', '');
    const idPart = rec.record_id || rec.recordId;
    const matched = yihuimindConfig.dashboard.projects.find((p) =>
      `${rec.title ?? ''} ${rec.account ?? ''}`.toLowerCase().includes(p.key.toLowerCase()),
    );
    const projectSlug = matched?.key ?? yihuimindConfig.marketing.defaultProjectId;
    docPath = `/docs/${projectSlug}/posts/${datePart}-${timePart}-${idPart}`;
  }
  return docPath;
}

export function extractPublishedHref(raw?: string): string {
  const s = String(raw || '').trim();
  if (!s) return '';
  const mdMatch = s.match(/\((https?:\/\/[^)\s]+)\)/i);
  if (mdMatch) return mdMatch[1];
  const urlMatch = s.match(/https?:\/\/[^\s)\]]+/i);
  return urlMatch ? urlMatch[0] : '';
}

export function getLangBadgeInfo(rawLang?: string): LangBadgeInfo {
  const s = String(rawLang || '').trim();
  if (s.includes('粤') || /cantonese|yue/i.test(s)) {
    return { short: '粤', label: '粤语', order: 3 };
  }
  if (s.includes('双语') || s.includes('雙語')) {
    return { short: '双语', label: '中英双语', order: 5 };
  }
  if (s.includes('简') || s.includes('簡')) {
    return { short: '简', label: '简体中文', order: 2 };
  }
  if (s.includes('繁')) {
    return { short: '繁', label: '繁体中文', order: 1 };
  }
  if (s.includes('英') || /english|\ben\b/i.test(s)) {
    return { short: '英', label: '英文', order: 4 };
  }
  return {
    short: s ? s.slice(0, 2) : '其他',
    label: s || '未标语言',
    order: 6,
  };
}

export function getShortLangTag(rawLang?: string): string {
  const s = String(rawLang || '').trim();
  if (!s) return '';
  return getLangBadgeInfo(s).short;
}

export function getRecordTopicInfo(rec: BoardRecord): {
  key: string;
  cleanTitle: string;
  langTag: string;
  mediaKind: string;
} {
  let ap = String(rec.localAssetPath || '')
    .trim()
    .split('\n')[0]
    .split('?')[0];
  ap = ap
    .replace(/（[^）]*）\s*$/, '')
    .replace(/\([^)]*\)\s*$/, '')
    .trim();
  const parts = ap.split('/').filter(Boolean);
  const fn = parts.length > 0 ? parts[parts.length - 1] : '';
  const dirPart = parts.length > 1 ? parts[parts.length - 2] : '';

  let stem = '';
  let mediaKind = '纯文';
  if (fn && /\.[a-zA-Z0-9]+$/.test(fn)) {
    if (/\.(mp4|mov|m4v|webm)$/i.test(fn)) mediaKind = '视频';
    else if (/\.(jpe?g|png|webp|gif|svg|avif)$/i.test(fn)) mediaKind = '图文';

    stem = fn.replace(/\.[a-zA-Z0-9]+$/, '').toLowerCase();
    stem = stem.replace(/-\d+$/, '');
    const tokenRe =
      /-(?:tiktok-v\d+|hsinyi-v\d+|v\d+|zh-tw|zh-hant|zh-hans|zh-cn|zh|tw|cn|en|yue|hk|16x9|9x16|4x5|1x1|4k30|4k60|1080p60|1080p|2k|4k|vertical|review)(?=-|$)/g;
    let prev: string | null = null;
    while (prev !== stem) {
      prev = stem;
      stem = stem.replace(tokenRe, '');
    }
    stem = stem.replace(/^[-_]+|[-_]+$/g, '');
  }

  const rawTitle = String(rec.title || '').trim();
  let cleanTitle = rawTitle.replace(/^(?:官号|官方号|个人号|个人视角)\s*[·•｜|-]\s*/i, '');
  while (true) {
    const nextTitle = cleanTitle.replace(
      /\s*(?:（[^）]*(?:英文|繁中|繁体|简体|双语|粤语|EN|Threads|Instagram|TikTok|YouTube|Facebook|X|国内|个人号|官号|Official)[^）]*）|\([^)]*(?:EN|Official|Threads|Instagram|TikTok|YouTube|Facebook|X)[^)]*\))\s*$/i,
      '',
    );
    if (nextTitle === cleanTitle) break;
    cleanTitle = nextTitle;
  }
  cleanTitle = cleanTitle.replace(/\s*（首发）\s*$/, '').trim() || rawTitle || '未命名内容';

  const key = stem ? `asset:${dirPart}/${stem}` : `title:${cleanTitle.toLowerCase()}`;
  return {
    key,
    cleanTitle,
    langTag: getShortLangTag(rec.language),
    mediaKind,
  };
}

export function resolveLocalMediaItems(rawLocalPath?: string): ResolvedMediaItem[] {
  if (!rawLocalPath || typeof rawLocalPath !== 'string') return [];
  const trimmed = rawLocalPath.trim();
  const isRemoteUrl = /^https?:\/\//i.test(trimmed);
  if (!trimmed.startsWith('/') && !isRemoteUrl) return [];

  const noteMatch = trimmed.match(/（([^）]*)）\s*$/) || trimmed.match(/\(([^)]*)\)\s*$/);
  const noteText = noteMatch ? noteMatch[1] : '';
  const basePath = trimmed
    .replace(/（[^）]*）\s*$/, '')
    .replace(/\([^)]*\)\s*$/, '')
    .trim();

  if (!basePath.startsWith('/') && !/^https?:\/\//i.test(basePath)) return [];

  let paths = basePath
    .split(/[\n,|]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const multiMatch = noteText.match(/((?:-\d+\/)+-\d+)/);
  if (multiMatch && paths.length === 1) {
    const suffixes = multiMatch[1].split('/').filter(Boolean);
    const extMatch = paths[0].match(/^(.*?)-\d+(\.[a-zA-Z0-9]+)$/);
    if (extMatch && suffixes.length > 1) {
      const prefix = extMatch[1];
      const ext = extMatch[2];
      paths = suffixes.map((s) => `${prefix}${s}${ext}`);
    }
  }

  const resolved: ResolvedMediaItem[] = [];
  for (const p of paths) {
    const cleanP = p.split('?')[0];
    const fileName = cleanP.split('/').pop() || cleanP;
    const isVideo = /\.(mp4|mov|m4v|webm)$/i.test(fileName);
    const isImage = /\.(jpe?g|png|webp|gif|svg|avif)$/i.test(fileName);
    if (!isVideo && !isImage) continue;
    const isHttp = /^https?:\/\//i.test(p);
    const encoded = encodeURIComponent(p);
    resolved.push({
      path: p,
      name: fileName,
      type: isVideo ? 'video' : 'image',
      isRemote: isHttp,
      streamUrl: isHttp
        ? isVideo && !p.includes('#')
          ? `${p}#t=0.1`
          : p
        : `/api/local-media?path=${encoded}`,
      posterUrl: isVideo && !isHttp ? `/api/local-media?path=${encoded}&poster=1` : '',
    });
  }
  return resolved;
}

export function getRecordRevealTarget(rec: BoardRecord): RevealTarget | null {
  const mediaItems = resolveLocalMediaItems(rec.localAssetPath || rec.local_asset_path);
  const firstLocalMedia = mediaItems.find((item) => !item.isRemote);
  if (firstLocalMedia) {
    return {
      path: firstLocalMedia.path,
      label: '本地素材原文件',
      fileName: firstLocalMedia.name,
    };
  }

  const markdownPath = String(rec.markdownPath || rec.markdown_path || '').trim();
  if (markdownPath) {
    const fileName = markdownPath.split('/').pop() || markdownPath;
    return {
      path: markdownPath,
      label: 'Markdown 原文',
      fileName,
    };
  }

  const firstRemoteMedia = mediaItems.find((item) => item.isRemote);
  if (firstRemoteMedia) {
    return {
      path: firstRemoteMedia.path,
      label: '素材原文件',
      fileName: firstRemoteMedia.name,
    };
  }

  return null;
}

export function buildTopicGroups(dayPostsAll: BoardRecord[]): TopicGroup[] {
  const groupMap = new Map<
    string,
    {
      key: string;
      titles: string[];
      langs: Set<string>;
      mediaKind: string;
      records: BoardRecord[];
      firstAt: number;
      lastAt: number;
      counts: Record<NormalizedStatus, number>;
    }
  >();

  dayPostsAll.forEach((rec) => {
    const info = getRecordTopicInfo(rec);
    let group = groupMap.get(info.key);
    if (!group) {
      group = {
        key: info.key,
        titles: [],
        langs: new Set(),
        mediaKind: info.mediaKind,
        records: [],
        firstAt: rec.scheduledAt || 0,
        lastAt: rec.scheduledAt || 0,
        counts: { 编写中: 0, 待发布: 0, 发布完: 0 },
      };
      groupMap.set(info.key, group);
    }
    group.titles.push(info.cleanTitle);
    if (info.langTag) group.langs.add(info.langTag);
    if (group.mediaKind === '纯文' && info.mediaKind !== '纯文') {
      group.mediaKind = info.mediaKind;
    }
    if (rec.scheduledAt) {
      if (!group.firstAt || rec.scheduledAt < group.firstAt) {
        group.firstAt = rec.scheduledAt;
      }
      if (!group.lastAt || rec.scheduledAt > group.lastAt) {
        group.lastAt = rec.scheduledAt;
      }
    }
    const st = normalizeStatus(rec.status);
    group.counts[st] = (group.counts[st] || 0) + 1;
    group.records.push(rec);
  });

  return [...groupMap.values()].map((g, idx) => {
    const cjkTitles = g.titles.filter((t) => /[\u4e00-\u9fff]/.test(t));
    const label =
      cjkTitles.length > 0
        ? cjkTitles.reduce((a, b) => (a.length <= b.length ? a : b))
        : g.titles[0];
    const langOrder: Record<string, number> = {
      繁: 1,
      简: 2,
      粤: 3,
      英: 4,
      双语: 5,
    };
    const langs = [...g.langs].sort((a, b) => (langOrder[a] || 9) - (langOrder[b] || 9));

    const variantMap = new Map<
      string,
      {
        idx: number;
        items: ResolvedMediaItem[];
        fileName: string;
        ratioHint: string;
        langSet: Set<string>;
      }
    >();
    const recordVariantIndex = new Map<string, number>();

    g.records.forEach((rec) => {
      const mediaItems = resolveLocalMediaItems(rec.localAssetPath);
      if (mediaItems.length === 0) return;
      const vKey = mediaItems.map((m) => m.streamUrl).join('|');
      let vObj = variantMap.get(vKey);
      if (!vObj) {
        const firstName = mediaItems[0].name || '';
        let ratioHint = '';
        if (/9x16|vertical|shorts|tiktok/i.test(firstName)) {
          ratioHint = '竖版 9:16';
        } else if (/16x9/i.test(firstName)) {
          ratioHint = '横版 16:9';
        } else if (/4k/i.test(firstName)) {
          ratioHint = '4K';
        }
        vObj = {
          idx: variantMap.size,
          items: mediaItems,
          fileName: mediaItems.length > 1 ? `${firstName} 等 ${mediaItems.length} 张` : firstName,
          ratioHint,
          langSet: new Set(),
        };
        variantMap.set(vKey, vObj);
      }
      const lg = getShortLangTag(rec.language);
      if (lg) vObj.langSet.add(lg);
      recordVariantIndex.set(rec.recordId, vObj.idx);
    });

    const variants: MediaVariant[] = [...variantMap.values()].map((v) => {
      const lgStr = [...v.langSet].join('/') || '通用';
      const tabLabel = v.ratioHint ? `${lgStr} · ${v.ratioHint}` : `${lgStr}素材`;
      return {
        idx: v.idx,
        items: v.items,
        fileName: v.fileName,
        ratioHint: v.ratioHint,
        tabLabel,
      };
    });

    const startT = g.firstAt ? toTimeStr(g.firstAt) : '--:--';
    const endT = g.lastAt ? toTimeStr(g.lastAt) : '--:--';
    const timeWindow = startT === endT ? startT : `${startT} – ${endT}`;

    return {
      key: g.key,
      indexStr: pad2(idx + 1),
      label,
      count: g.records.length,
      counts: g.counts,
      langs,
      mediaKind: g.mediaKind,
      timeWindow,
      records: g.records,
      variants,
      recordVariantIndex,
    };
  });
}

export function buildLanguageLanes(records: BoardRecord[]): LanguageLane[] {
  const laneMap = new Map<
    string,
    {
      info: LangBadgeInfo;
      records: BoardRecord[];
      accounts: Map<string, AccountMeta>;
    }
  >();

  records.forEach((rec) => {
    const lInfo = getLangBadgeInfo(rec.language);
    let lane = laneMap.get(lInfo.short);
    if (!lane) {
      lane = { info: lInfo, records: [], accounts: new Map() };
      laneMap.set(lInfo.short, lane);
    }
    lane.records.push(rec);
    if (rec.account && !lane.accounts.has(rec.account)) {
      lane.accounts.set(rec.account, getAccountMeta(rec.account));
    }
  });

  return [...laneMap.values()]
    .sort((a, b) => a.info.order - b.info.order)
    .map((lane) => ({
      info: lane.info,
      records: lane.records,
      accounts: [...lane.accounts.entries()],
    }));
}
