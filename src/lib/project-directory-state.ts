/**
 * 首页项目卡片的「归档」「删除」状态。
 *
 * 数据存在 Postgres（project_flags 表），与回收站（./trash）同一套模式，
 * 这个模块只放与运行环境无关的类型和纯函数，服务端读写见 ./project-directory-state-store。
 */

export type ProjectDirectoryState = {
  version: 1;
  archivedIds: string[];
  deletedIds: string[];
};

export const emptyProjectDirectoryState: ProjectDirectoryState = {
  version: 1,
  archivedIds: [],
  deletedIds: [],
};

function toStringIdSet(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((id): id is string => typeof id === 'string'))]
    : [];
}

/** 手写或历史版本的文件也要能读，坏数据直接丢掉而不是让页面崩掉。 */
export function normalizeProjectDirectoryState(value: unknown): ProjectDirectoryState {
  if (typeof value !== 'object' || value === null) return emptyProjectDirectoryState;

  const record = value as Record<string, unknown>;
  return {
    version: 1,
    archivedIds: toStringIdSet(record.archivedIds),
    deletedIds: toStringIdSet(record.deletedIds),
  };
}
