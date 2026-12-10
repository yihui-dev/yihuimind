'use client';

import {
  SidebarFolder,
  SidebarFolderContent,
  SidebarFolderLink,
  SidebarFolderTrigger,
  useFolder,
  useFolderDepth,
} from 'fumadocs-ui/components/sidebar/base';
import type { SidebarPageTreeComponents } from 'fumadocs-ui/components/sidebar/page-tree';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';

import { currentBulkState, subscribeBulkFolders } from '@/lib/docs-folder-bulk';
import { isCurrentDocsUrl } from '@/lib/docs-path';
import { getSidebarTrashMeta } from '@/lib/trash-meta';

import { DocsSidebarActions } from './docs-sidebar-actions';
import { DocsSidebarLabel } from './docs-sidebar-label';

const storagePrefix = 'yihuimind:docs-folder:';
const openFolders = new Map<string, boolean>();

function getFolderKey(
  item: Parameters<NonNullable<SidebarPageTreeComponents['Folder']>>[0]['item'],
) {
  const urls = [
    item.index?.url,
    ...item.children.flatMap((child) => (child.type === 'page' ? [child.url] : [])),
  ].filter(Boolean);

  return `${storagePrefix}${urls.join('|') || String(item.name)}`;
}

/**
 * 把 fumadocs 折叠夹的真实 open 状态写回 localStorage。
 *
 * 必须挂在 SidebarFolder 内部才能读到 FolderContext；也不能靠点击回调去猜下一次状态：
 * 折叠夹可能被点击以外的原因打开（导航命中当前路径时 fumadocs 会强制展开），
 * 而后台标签页里 requestAnimationFrame 根本不会触发，状态就会一直存不下来。
 */
function FolderOpenStatePersistence({ storageKey }: { storageKey: string }) {
  const folder = useFolder();
  const open = folder?.open;
  const setOpen = folder?.setOpen;

  useEffect(() => {
    if (open === undefined) return;
    openFolders.set(storageKey, open);
    window.localStorage.setItem(storageKey, String(open));
  }, [open, storageKey]);

  // 「全部展开 / 全部收起」：已挂载的折叠夹跟着信号走，随后由上面的 effect 落盘。
  useEffect(() => {
    if (!setOpen) return;
    return subscribeBulkFolders((next) => setOpen(next));
  }, [setOpen]);

  return null;
}

export function DocsSidebarFolder({
  item,
  children,
}: Parameters<NonNullable<SidebarPageTreeComponents['Folder']>>[0]) {
  const parentDepth = useFolderDepth();
  const pathname = usePathname();
  const storageKey = getFolderKey(item);
  const defaultOpen = item.defaultOpen ?? parentDepth === 0;
  const [initialOpen, setInitialOpen] = useState<boolean | null>(
    () => openFolders.get(storageKey) ?? null,
  );

  useEffect(() => {
    // 做过「全部展开 / 收起」之后挂载的折叠夹（展开父级才渲染出来的子级、切换项目后的新树）
    // 跟随那次批量操作，否则读各自记忆的状态。
    const bulk = currentBulkState();
    const stored = window.localStorage.getItem(storageKey);
    const nextOpen = bulk ?? (stored === null ? defaultOpen : stored === 'true');
    openFolders.set(storageKey, nextOpen);
    setInitialOpen(nextOpen);
  }, [defaultOpen, storageKey]);

  const offset = `calc(${2 + 3 * parentDepth} * var(--spacing))`;
  const itemClassName =
    'docs-sidebar-folder-control relative flex w-full flex-row items-center gap-1.5 py-1 pe-2 text-start text-fd-muted-foreground transition-colors hover:text-fd-accent-foreground hover:transition-none [&_svg]:size-4 [&_svg]:shrink-0';

  if (initialOpen === null) return null;

  const trashMeta = getSidebarTrashMeta(item);

  return (
    <SidebarFolder collapsible={item.collapsible} active={false} defaultOpen={initialOpen}>
      <FolderOpenStatePersistence storageKey={storageKey} />
      <div className="docs-sidebar-row">
        {item.index ? (
          <SidebarFolderLink
            href={item.index.url}
            active={isCurrentDocsUrl(item.index.url, pathname)}
            external={item.index.external}
            className={itemClassName}
            style={{ paddingInlineStart: offset }}
          >
            {item.icon}
            <DocsSidebarLabel>{item.name}</DocsSidebarLabel>
          </SidebarFolderLink>
        ) : (
          <SidebarFolderTrigger className={itemClassName} style={{ paddingInlineStart: offset }}>
            {item.icon}
            <DocsSidebarLabel>{item.name}</DocsSidebarLabel>
          </SidebarFolderTrigger>
        )}
        {trashMeta ? <DocsSidebarActions meta={trashMeta} /> : null}
      </div>
      <SidebarFolderContent className="docs-sidebar-folder-content relative before:absolute before:inset-y-1 before:inset-s-2.5 before:w-px before:bg-fd-border before:content-['']">
        <div className="flex flex-col gap-0.5 pt-0.5">{children}</div>
      </SidebarFolderContent>
    </SidebarFolder>
  );
}
