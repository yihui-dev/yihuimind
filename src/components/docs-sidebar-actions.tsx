'use client';

import { Menu } from '@base-ui/react/menu';
import { ArchiveIcon, DotsThreeIcon, TrashIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { useTrashActions } from '@/hooks/use-trash-actions';
import { describeFolderPath } from '@/lib/trash';
import type { SidebarTrashMeta } from '@/lib/trash-meta';

/**
 * 侧边栏条目右侧的「三个点」菜单：归档和删除都是假删除，进「回收站」页面后可以还原。
 *
 * 按钮压在折叠箭头的位置上（绝对定位），只在悬停或菜单展开时出现，
 * 不占据行内宽度，避免鼠标进出时整列条目重排。
 */
export function DocsSidebarActions({ meta }: { meta: SidebarTrashMeta }) {
  const { moveToTrash, archive, isPending } = useTrashActions();
  const [open, setOpen] = useState(false);
  const label = meta.kind === 'folder' ? '文件夹' : '文档';
  // 文档记的是所在文件夹，文件夹记的是自己，提示里要显示各自的「所在位置」。
  const location = describeFolderPath(
    meta.kind === 'folder' ? meta.folderPath.slice(0, -1) : meta.folderPath,
  );
  const scope = meta.kind === 'folder' ? '，里面的内容会一起隐藏' : '';

  async function runArchive() {
    const failure = await archive(meta);
    if (failure) window.alert(failure);
  }

  async function runDelete() {
    if (
      !window.confirm(
        `删除${label}“${meta.title}”？\n\n所在位置：${meta.projectTitle} / ${location}${scope}。\n删除后可在左下角「回收站」里还原。`,
      )
    ) {
      return;
    }

    const failure = await moveToTrash(meta);
    if (failure) window.alert(failure);
  }

  return (
    <Menu.Root open={open} onOpenChange={setOpen}>
      <Menu.Trigger
        aria-label={`${label}“${meta.title}”的更多操作`}
        className={`docs-sidebar-actions${open ? ' is-open' : ''}`}
        disabled={isPending}
        title="更多操作"
      >
        <DotsThreeIcon size={16} weight="bold" aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal className="docs-sidebar-actions-portal">
        <Menu.Positioner
          className="docs-sidebar-actions-positioner"
          sideOffset={4}
          align="end"
          collisionPadding={12}
        >
          <Menu.Popup className="docs-sidebar-actions-popup">
            <Menu.Item className="docs-sidebar-actions-item" onClick={runArchive}>
              <ArchiveIcon size={14} weight="bold" aria-hidden="true" />
              归档
            </Menu.Item>
            <Menu.Item
              className="docs-sidebar-actions-item docs-sidebar-actions-danger"
              onClick={runDelete}
            >
              <TrashIcon size={14} weight="bold" aria-hidden="true" />
              删除
            </Menu.Item>
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
