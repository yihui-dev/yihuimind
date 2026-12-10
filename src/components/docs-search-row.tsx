'use client';

import {
  FullSearchTrigger,
  type FullSearchTriggerProps,
} from 'fumadocs-ui/layouts/shared/slots/search-trigger';

import { DocsFoldersToggle } from './docs-folders-toggle';

/**
 * 侧栏搜索行：fumadocs 原生搜索触发器 + 文件夹全部展开/收起开关。
 * 通过 DocsLayout 的 slots.searchTrigger.full 替换默认实现，所以两者天然同处一行。
 */
export function DocsSearchRow(props: FullSearchTriggerProps) {
  return (
    <div className="docs-search-row">
      <FullSearchTrigger {...props} className="docs-search-trigger" />
      <DocsFoldersToggle />
    </div>
  );
}
