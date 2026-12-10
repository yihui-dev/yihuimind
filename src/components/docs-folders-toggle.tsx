'use client';

import { ArrowsInLineVerticalIcon, ArrowsOutLineVerticalIcon } from '@phosphor-icons/react';
import { useState } from 'react';

import { currentBulkState, emitBulkFolders } from '@/lib/docs-folder-bulk';

/** 搜索框右侧的「展开 / 收起全部文件夹」开关。 */
export function DocsFoldersToggle() {
  const [expanded, setExpanded] = useState(() => currentBulkState() ?? false);

  function toggle() {
    const next = !expanded;
    setExpanded(next);
    emitBulkFolders(next);
  }

  const label = expanded ? '收起全部文件夹' : '展开全部文件夹';

  return (
    <button
      aria-label={label}
      aria-pressed={expanded}
      className="docs-folders-toggle"
      onClick={toggle}
      title={label}
      type="button"
    >
      {expanded ? (
        <ArrowsInLineVerticalIcon size={14} weight="bold" aria-hidden="true" />
      ) : (
        <ArrowsOutLineVerticalIcon size={14} weight="bold" aria-hidden="true" />
      )}
    </button>
  );
}
