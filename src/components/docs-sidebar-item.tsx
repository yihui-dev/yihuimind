'use client';

import { SidebarItem, useFolderDepth } from 'fumadocs-ui/components/sidebar/base';
import type { SidebarPageTreeComponents } from 'fumadocs-ui/components/sidebar/page-tree';
import { usePathname } from 'next/navigation';

import { isCurrentDocsUrl } from '@/lib/docs-path';
import { getSidebarTrashMeta } from '@/lib/trash-meta';

import { DocsSidebarActions } from './docs-sidebar-actions';
import { DocsSidebarLabel } from './docs-sidebar-label';

/**
 * 文档条目：在 fumadocs 默认样式的基础上，悬停时露出删除按钮。
 * 删除按钮必须放在链接外面，否则就成了嵌套的可点击元素。
 */
export function DocsSidebarItem({
  item,
}: Parameters<NonNullable<SidebarPageTreeComponents['Item']>>[0]) {
  const depth = useFolderDepth();
  const pathname = usePathname();
  const meta = getSidebarTrashMeta(item);
  const active = isCurrentDocsUrl(item.url, pathname);

  return (
    <div className="docs-sidebar-row">
      <SidebarItem
        active={active}
        className="docs-sidebar-page-control relative flex w-full flex-row items-center gap-1.5 rounded-lg py-1 pe-2 text-start text-fd-muted-foreground transition-colors hover:text-fd-accent-foreground hover:transition-none [&_svg]:size-4 [&_svg]:shrink-0"
        external={item.external}
        href={item.url}
        icon={item.icon}
        style={{ paddingInlineStart: `calc(${2 + 3 * depth} * var(--spacing))` }}
      >
        <DocsSidebarLabel>{item.name}</DocsSidebarLabel>
      </SidebarItem>
      {meta ? <DocsSidebarActions meta={meta} /> : null}
    </div>
  );
}
