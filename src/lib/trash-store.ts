import { withDb, type QueryFn } from './db';
import { normalizeTrashRecord, type TrashRecord } from './trash';
const iso = (v: Date | string | null) => (v instanceof Date ? v.toISOString() : (v ?? undefined));
export async function readTrashWithQuery(q: QueryFn): Promise<TrashRecord> {
  const items = (
    await q("SELECT * FROM trash_items WHERE status<>'restored' ORDER BY deleted_at DESC")
  ).rows;
  const relocations = (await q('SELECT * FROM trash_relocations ORDER BY restored_at DESC')).rows;
  return normalizeTrashRecord({
    items: items.map((r) => ({
      id: r.id,
      version: r.version,
      kind: r.kind,
      status: r.status,
      title: r.title,
      projectId: r.project_id,
      projectTitle: r.project_title,
      folderPath: r.folder_path,
      url: r.url,
      documentId: r.document_id,
      deletedAt: iso(r.deleted_at),
      purgedAt: iso(r.purged_at),
    })),
    relocations: relocations.map((r) => ({
      kind: r.kind,
      key: r.key,
      projectId: r.project_id,
      originalFolderPath: r.original_folder_path,
      restoredAt: iso(r.restored_at),
    })),
  });
}
/** Connection failures propagate; an unavailable database is never an empty bin. */
export async function readTrashRecord() {
  return withDb(readTrashWithQuery);
}
/** Whole-bin writes are deliberately disabled. All mutations use versioned platform service. */
export async function writeTrashRecord(_record: TrashRecord): Promise<void> {
  throw new Error('Whole-bin writes are disabled; use platform service');
}
