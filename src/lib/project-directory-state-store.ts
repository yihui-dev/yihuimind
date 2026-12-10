import { withDb } from './db';
import {
  normalizeProjectDirectoryState,
  type ProjectDirectoryState,
} from './project-directory-state';
export async function readProjectDirectoryState(
  _options: { fresh?: boolean } = {},
): Promise<ProjectDirectoryState> {
  return withDb(async (q) => {
    const rows = (await q('SELECT project_id,flag FROM project_flags')).rows;
    return normalizeProjectDirectoryState({
      archivedIds: rows.filter((r) => r.flag === 'archived').map((r) => r.project_id),
      deletedIds: rows.filter((r) => r.flag === 'deleted').map((r) => r.project_id),
    });
  });
}
/** Legacy whole-state writes are rejected: callers must name a single flag operation. */
export async function writeProjectDirectoryState(_state: ProjectDirectoryState): Promise<void> {
  throw new Error('Whole-state writes are disabled; use platform service');
}
