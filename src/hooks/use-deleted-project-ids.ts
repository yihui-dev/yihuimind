'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';

import {
  fetchProjectDirectoryState,
  updateProjectDirectoryFlag,
  sameIdList,
} from '@/lib/project-directory-state-client';

type DeletableProject = {
  id: string;
  version?: number;
  deleted?: boolean;
};

const trashChangeEvent = 'yihuimind:trash-change';

export function useDeletedProjectIds(projects: DeletableProject[]) {
  // 用字符串 key 而不是数组引用做依赖：父组件每次重渲染传进来的 projects 都是新数组，
  // 按引用会让 effect 反复触发、反复请求接口。
  const observedVersionKey = projects
    .map((project) => `${project.id}:${project.version ?? ''}`)
    .join('\n');
  const configuredKey = projects
    .filter((project) => project.deleted)
    .map((project) => project.id)
    .join('\n');
  const configuredIds = useMemo(
    () => (configuredKey ? configuredKey.split('\n') : []),
    [configuredKey],
  );
  const [deletedIds, setDeletedIds] = useState<string[]>(configuredIds);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');

  useEffect(() => {
    let cancelled = false;

    function handleExternalChange(event: Event) {
      const detail = (event as CustomEvent<string[]>).detail;
      if (Array.isArray(detail)) setDeletedIds(detail);
    }

    void fetchProjectDirectoryState().then((payload) => {
      const next = payload?.state?.deletedIds;
      if (cancelled) return;
      if (!next) {
        setError('项目状态读取失败，请刷新后重试');
        return;
      }
      // 读取失败（离线、没有本机后端等）时保留仓库里配置的默认删除状态。
      setDeletedIds((current) => (sameIdList(current, next) ? current : next));
    });

    window.addEventListener(trashChangeEvent, handleExternalChange);
    return () => {
      cancelled = true;
      window.removeEventListener(trashChangeEvent, handleExternalChange);
    };
  }, [configuredIds, observedVersionKey]);

  const setProjectDeleted = useCallback(async (projectId: string, deleted: boolean) => {
    setError('');
    setStatus('');
    setSaving(true);
    try {
      const payload = await updateProjectDirectoryFlag('deleted', projectId, deleted);
      if (payload?.state?.deletedIds) {
        setDeletedIds(payload.state.deletedIds);
        window.dispatchEvent(
          new CustomEvent(trashChangeEvent, { detail: payload.state.deletedIds }),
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

  return { deletedIds, setProjectDeleted, error, saving, status };
}
