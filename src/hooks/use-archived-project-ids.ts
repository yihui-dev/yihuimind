'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  fetchProjectDirectoryState,
  updateProjectDirectoryFlag,
  sameIdList,
} from '@/lib/project-directory-state-client';

type ArchivableProject = {
  id: string;
  version?: number;
  archived?: boolean;
};

const archiveChangeEvent = 'yihuimind:archive-change';

export function useArchivedProjectIds(projects: ArchivableProject[]) {
  // 用字符串 key 而不是数组引用做依赖：父组件每次重渲染传进来的 projects 都是新数组，
  // 按引用会让 effect 反复触发、反复请求接口。
  const observedVersionKey = projects
    .map((project) => `${project.id}:${project.version ?? ''}`)
    .join('\n');
  const configuredKey = projects
    .filter((project) => project.archived)
    .map((project) => project.id)
    .join('\n');
  const configuredIds = useMemo(
    () => (configuredKey ? configuredKey.split('\n') : []),
    [configuredKey],
  );
  const [archivedIds, setArchivedIds] = useState<string[]>(configuredIds);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');

  useEffect(() => {
    let cancelled = false;

    function handleExternalChange(event: Event) {
      const detail = (event as CustomEvent<string[]>).detail;
      if (Array.isArray(detail)) setArchivedIds(detail);
    }

    void fetchProjectDirectoryState().then((payload) => {
      const next = payload?.state?.archivedIds;
      if (cancelled) return;
      if (!next) {
        setError('项目状态读取失败，请刷新后重试');
        return;
      }
      // 读取失败（离线、没有本机后端等）时保留仓库里配置的默认归档状态。
      setArchivedIds((current) => (sameIdList(current, next) ? current : next));
    });

    window.addEventListener(archiveChangeEvent, handleExternalChange);
    return () => {
      cancelled = true;
      window.removeEventListener(archiveChangeEvent, handleExternalChange);
    };
  }, [configuredIds, observedVersionKey]);

  const setProjectArchived = useCallback(async (projectId: string, archived: boolean) => {
    setError('');
    setStatus('');
    setSaving(true);
    try {
      const payload = await updateProjectDirectoryFlag('archived', projectId, archived);
      if (payload?.state?.archivedIds) {
        setArchivedIds(payload.state.archivedIds);
        window.dispatchEvent(
          new CustomEvent(archiveChangeEvent, { detail: payload.state.archivedIds }),
        );
      }
      setStatus('已保存');
      return true;
    } catch (caught) {
      setError((caught as Error).message);
      return false;
    } finally {
      setSaving(false);
    }
  }, []);

  return { archivedIds, setProjectArchived, error, saving, status };
}
