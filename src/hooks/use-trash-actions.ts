'use client';

import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';

import type { SidebarTrashMeta } from '@/lib/trash-meta';
import { documentTrashId, folderTrashId } from '@/lib/trash';

type TrashAction =
  | ({ action: 'delete' | 'archive' } & SidebarTrashMeta)
  | { action: 'restore'; id: string; expectedVersion: number }
  | { action: 'purge'; id: string; expectedVersion: number };

/**
 * 回收站写操作统一走 /api/trash：服务端改数据库并让页面缓存失效，
 * 这里只负责发请求、刷新路由，并把错误信息交回给调用方。
 * 成功返回 undefined，失败返回可以直接展示的原因。
 */
export function useTrashActions() {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [error, setError] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState('');

  async function run(payload: TrashAction) {
    setError('');
    setStatus('');
    setSaving(true);
    try {
      let expectedVersion = 'expectedVersion' in payload ? payload.expectedVersion : 0;
      if (payload.action === 'delete' || payload.action === 'archive') {
        const snapshot = await fetch('/api/trash', { cache: 'no-store' });
        const data = await snapshot.json();
        if (!snapshot.ok || !data.versions)
          throw new Error(data.error ?? '无法读取回收站版本，请刷新后重试');
        const id =
          payload.kind === 'document'
            ? documentTrashId(payload.url ?? '')
            : folderTrashId(payload.projectId, payload.folderPath);
        expectedVersion = data.versions[id] ?? 0;
      }
      const response = await fetch('/api/trash', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...payload, expectedVersion, idempotencyKey: crypto.randomUUID() }),
      });
      const result = (await response.json()) as { error?: string };

      if (!response.ok) {
        const message = result.error ?? '回收站操作失败';
        setError(message);
        return message;
      }
    } catch (caught) {
      const message =
        caught instanceof Error ? caught.message : '无法确认回收站操作是否保存，请刷新查看后重试';
      setError(message);
      return message;
    } finally {
      setSaving(false);
    }

    setStatus('已保存');
    startTransition(() => router.refresh());
    return undefined;
  }

  return {
    isPending: isPending || saving,
    error,
    status,
    moveToTrash: (meta: SidebarTrashMeta) => run({ action: 'delete', ...meta }),
    archive: (meta: SidebarTrashMeta) => run({ action: 'archive', ...meta }),
    restoreFromTrash: (id: string, expectedVersion: number) =>
      run({ action: 'restore', id, expectedVersion }),
    purgeFromTrash: (id: string, expectedVersion: number) =>
      run({ action: 'purge', id, expectedVersion }),
  };
}
