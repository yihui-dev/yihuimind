import type { ProjectDirectoryState } from './project-directory-state';

export type ProjectDirectoryStatePayload = {
  state?: Partial<ProjectDirectoryState>;
  versions?: Record<string, number>;
};
const cacheTtlMs = 3000;
let cached: { at: number; promise: Promise<ProjectDirectoryStatePayload | undefined> } | undefined;
const observedVersions = new Map<string, number>();
const writes = new Map<string, Promise<unknown>>();
function remember(payload: ProjectDirectoryStatePayload) {
  const versions =
    payload.versions ??
    (payload.state as { versions?: Record<string, number> } | undefined)?.versions ??
    {};
  for (const [id, version] of Object.entries(versions)) observedVersions.set(id, version);
  return payload;
}
export function fetchProjectDirectoryState(): Promise<ProjectDirectoryStatePayload | undefined> {
  if (cached && Date.now() - cached.at < cacheTtlMs) return cached.promise;
  const promise = fetch('/api/project-directory-state', { cache: 'no-store' })
    .then(async (response) => (response.ok ? remember(await response.json()) : undefined))
    .catch(() => undefined);
  cached = { at: Date.now(), promise };
  return promise;
}
export function invalidateProjectDirectoryState() {
  cached = undefined;
}
export async function updateProjectDirectoryFlag(
  kind: 'archived' | 'deleted',
  projectId: string,
  value: boolean,
) {
  const previous = writes.get(projectId) ?? Promise.resolve();
  const task = previous
    .catch(() => undefined)
    .then(async () => {
      if (!observedVersions.has(projectId)) await fetchProjectDirectoryState();
      const expectedVersion = observedVersions.get(projectId);
      if (expectedVersion === undefined) throw new Error('无法读取项目版本，请刷新后重试');
      const response = await fetch('/api/project-directory-state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          kind,
          projectId,
          value,
          expectedVersion,
          idempotencyKey: crypto.randomUUID(),
        }),
      });
      const payload = await response.json();
      invalidateProjectDirectoryState();
      if (!response.ok) throw new Error(payload.error ?? '项目操作没有保存，请刷新后重试');
      return remember(payload as ProjectDirectoryStatePayload);
    });
  writes.set(projectId, task);
  try {
    return await task;
  } finally {
    if (writes.get(projectId) === task) writes.delete(projectId);
  }
}
export function sameIdList(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((id, index) => id === b[index]);
}
