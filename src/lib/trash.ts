/**
 * 项目内文档 / 文件夹的回收站（假删除）。
 *
 * 数据存在 Postgres（trash_items / trash_relocations 表）：删除时记录「原项目 + 原文件夹路径」，
 * 还原时优先回到原路径；原文件夹已被彻底删除或找不到时，退回该项目的根目录。
 *
 * 这个模块只放与运行环境无关的类型和纯函数，服务端读写见 ./trash-store，
 * 页面树的隐藏与搬迁见 ./docs-projects。
 */

export type TrashItemKind = 'document' | 'folder';

/**
 * trashed = 在回收站里可还原；archived = 已归档，同样从项目里隐藏、可还原，
 * 只是和「删除」分成两个互不干扰的桶；purged = 已彻底删除，只留墓碑保证它不再出现。
 */
export type TrashItemStatus = 'trashed' | 'purged' | 'archived';

/** 归档和删除都能还原，彻底删除不能。 */
export function isRestorableStatus(status: TrashItemStatus) {
  return status === 'trashed' || status === 'archived';
}

export type TrashItem = {
  id: string;
  version?: number;
  kind: TrashItemKind;
  status: TrashItemStatus;
  title: string;
  projectId: string;
  projectTitle: string;
  /** document：所在文件夹路径（空数组 = 项目根目录）；folder：含自身的完整路径。 */
  folderPath: string[];
  /** 文档的页面地址，同时用作唯一键。 */
  url?: string;
  /** documents.json 中的文档 id（能对应上时才有）。 */
  documentId?: string;
  /** 放进回收站或归档的时间。 */
  deletedAt: string;
  purgedAt?: string;
};

/** 还原时原文件夹已经找不到，被放回项目根目录的记录。 */
export type TrashRelocation = {
  kind: TrashItemKind;
  /** document = 规范化后的页面地址；folder = folderPathKey。 */
  key: string;
  projectId: string;
  originalFolderPath: string[];
  restoredAt: string;
};

export type TrashRecord = {
  version: 1;
  items: TrashItem[];
  relocations: TrashRelocation[];
};

export type TrashIndex = {
  /** 需要从项目里隐藏的文档地址（含已彻底删除的）。 */
  hiddenDocumentUrls: Set<string>;
  /** 需要隐藏的文件夹，键由 folderPathKey 生成。 */
  hiddenFolderKeys: Set<string>;
  /** 还原时落到项目根目录的文档地址。 */
  relocatedDocumentUrls: Set<string>;
  /** 还原时落到项目根目录的文件夹，键由 folderPathKey 生成。 */
  relocatedFolderKeys: Set<string>;
};

export const emptyTrashRecord: TrashRecord = {
  version: 1,
  items: [],
  relocations: [],
};

/**
 * 页面树里的地址是未编码的中文，documents.json 里的 href 是编码过的，
 * 比较前统一解码，避免同一个文档被当成两个。
 */
export function normalizeDocumentUrl(url: string) {
  try {
    return decodeURIComponent(url);
  } catch {
    return url;
  }
}

export function folderPathKey(projectId: string, folderPath: string[]) {
  return `${projectId}::${folderPath.join('/')}`;
}

export function documentTrashId(url: string) {
  return `document:${normalizeDocumentUrl(url)}`;
}

export function folderTrashId(projectId: string, folderPath: string[]) {
  return `folder:${folderPathKey(projectId, folderPath)}`;
}

export function describeFolderPath(folderPath: string[]) {
  return folderPath.length > 0 ? folderPath.join(' / ') : '项目根目录';
}

/**
 * 回收站条目的稳定身份：文档用页面地址，文件夹用「项目 + 原始路径」。
 * 文件夹即使被搬到根目录显示，身份也始终是它在页面树里的原始路径。
 */
export function trashItemKey(item: Pick<TrashItem, 'kind' | 'projectId' | 'folderPath' | 'url'>) {
  return item.kind === 'document'
    ? normalizeDocumentUrl(item.url ?? '')
    : folderPathKey(item.projectId, item.folderPath);
}

export function buildTrashIndex(record: TrashRecord): TrashIndex {
  const hiddenDocumentUrls = new Set<string>();
  const hiddenFolderKeys = new Set<string>();
  const relocatedDocumentUrls = new Set<string>();
  const relocatedFolderKeys = new Set<string>();

  for (const item of record.items) {
    if (item.kind === 'document') {
      if (item.url) hiddenDocumentUrls.add(normalizeDocumentUrl(item.url));
      continue;
    }
    hiddenFolderKeys.add(folderPathKey(item.projectId, item.folderPath));
  }

  for (const relocation of record.relocations) {
    if (relocation.kind === 'document') relocatedDocumentUrls.add(relocation.key);
    else relocatedFolderKeys.add(relocation.key);
  }

  return {
    hiddenDocumentUrls,
    hiddenFolderKeys,
    relocatedDocumentUrls,
    relocatedFolderKeys,
  };
}

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function normalizeTrashItem(value: unknown): TrashItem | undefined {
  if (typeof value !== 'object' || value === null) return undefined;

  const item = value as Record<string, unknown>;
  const kind =
    item.kind === 'folder' ? 'folder' : item.kind === 'document' ? 'document' : undefined;
  if (!kind) return undefined;
  if (typeof item.projectId !== 'string' || !isStringArray(item.folderPath)) return undefined;
  if (kind === 'document' && typeof item.url !== 'string') return undefined;
  if (kind === 'folder' && item.folderPath.length === 0) return undefined;

  return {
    id:
      typeof item.id === 'string' && item.id
        ? item.id
        : kind === 'document'
          ? documentTrashId(item.url as string)
          : folderTrashId(item.projectId, item.folderPath),
    kind,
    version: typeof item.version === 'number' ? item.version : undefined,
    status:
      item.status === 'purged' ? 'purged' : item.status === 'archived' ? 'archived' : 'trashed',
    title: typeof item.title === 'string' ? item.title : '未命名',
    projectId: item.projectId,
    projectTitle: typeof item.projectTitle === 'string' ? item.projectTitle : item.projectId,
    folderPath: item.folderPath,
    url: typeof item.url === 'string' ? item.url : undefined,
    documentId: typeof item.documentId === 'string' ? item.documentId : undefined,
    deletedAt: typeof item.deletedAt === 'string' ? item.deletedAt : new Date(0).toISOString(),
    purgedAt: typeof item.purgedAt === 'string' ? item.purgedAt : undefined,
  };
}

function normalizeRelocation(value: unknown): TrashRelocation | undefined {
  if (typeof value !== 'object' || value === null) return undefined;

  const relocation = value as Record<string, unknown>;
  if (typeof relocation.key !== 'string' || typeof relocation.projectId !== 'string') {
    return undefined;
  }

  return {
    kind: relocation.kind === 'folder' ? 'folder' : 'document',
    key: relocation.key,
    projectId: relocation.projectId,
    originalFolderPath: isStringArray(relocation.originalFolderPath)
      ? relocation.originalFolderPath
      : [],
    restoredAt:
      typeof relocation.restoredAt === 'string' ? relocation.restoredAt : new Date(0).toISOString(),
  };
}

/** 手写或历史版本的 trash.json 也要能读，坏数据直接丢掉而不是让页面崩掉。 */
export function normalizeTrashRecord(value: unknown): TrashRecord {
  if (typeof value !== 'object' || value === null) return emptyTrashRecord;

  const record = value as Record<string, unknown>;
  const items = Array.isArray(record.items)
    ? record.items.flatMap((item) => {
        const normalized = normalizeTrashItem(item);
        return normalized ? [normalized] : [];
      })
    : [];
  const relocations = Array.isArray(record.relocations)
    ? record.relocations.flatMap((relocation) => {
        const normalized = normalizeRelocation(relocation);
        return normalized ? [normalized] : [];
      })
    : [];

  return { version: 1, items, relocations };
}

/**
 * 回收站内容的指纹。
 *
 * fumadocs 的 TreeContextProvider 按 `$id` 缓存页面树（useMemo(..., [rawTree.$id])），
 * 所以删除 / 还原后必须让 `$id` 跟着变，侧边栏才会用上新的树。
 */
export function trashFingerprint(record: TrashRecord) {
  const source = JSON.stringify(record);
  let hash = 0x811c9dc5;

  for (let index = 0; index < source.length; index += 1) {
    hash ^= source.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }

  return (hash >>> 0).toString(36);
}

export function sortTrashItems(items: TrashItem[]) {
  return items.toSorted(
    (left, right) => new Date(right.deletedAt).getTime() - new Date(left.deletedAt).getTime(),
  );
}
