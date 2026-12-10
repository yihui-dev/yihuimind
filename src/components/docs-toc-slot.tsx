'use client';

import { CaretDoubleLeftIcon, CaretDoubleRightIcon, ListBulletsIcon } from '@phosphor-icons/react';
import { TOC, type TOCProps } from 'fumadocs-ui/layouts/docs/page/slots/toc';
import { useEffect, useState } from 'react';

import { DocsListenControls } from './docs-listen-controls';
import { useDocsPageContext } from './docs-page-context';
import { DocsPanelResizer } from './docs-panel-resizer';
import { OpenInAppMenu } from './open-in-app-menu';

const collapsedKey = 'ym-docs-right-collapsed';

/** 折叠时不渲染 #nd-toc，列宽回到 fumadocs 默认的 0；拖拽条写在布局上的内联宽度要一并清掉。 */
function markLayoutCollapsed(collapsed: boolean) {
  const layout = document.getElementById('nd-docs-layout');
  if (!layout) return;
  layout.dataset.tocCollapsed = String(collapsed);
  if (collapsed) layout.style.removeProperty('--fd-toc-width');
}

/**
 * 文档页右侧栏：展示页面目录，顶部工具条放「倍速听本页 / 转有声 PPT」「用外部应用打开当前文档」和折叠按钮。
 */
export function DocsTocSlot(props: TOCProps) {
  const context = useDocsPageContext();
  const [collapsed, setCollapsed] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(collapsedKey) === 'true') setCollapsed(true);
    } catch {
      // 读不到本地偏好就保持展开。
    }
  }, []);

  useEffect(() => {
    markLayoutCollapsed(collapsed);
  }, [collapsed]);

  function toggleCollapsed(next: boolean) {
    setCollapsed(next);
    try {
      window.localStorage.setItem(collapsedKey, String(next));
    } catch {
      // 忽略存储失败。
    }
  }

  const bar = (
    <>
      <DocsPanelResizer />
      <div className="docs-panel-bar">
        <div className="docs-panel-switch" aria-label="右侧栏标题">
          <span className="docs-panel-tab" aria-selected="true">
            <ListBulletsIcon size={14} weight="bold" aria-hidden="true" />
            目录
          </span>
        </div>
        <div className="docs-panel-actions">
          {context?.filePath ? <OpenInAppMenu path={context.filePath} /> : null}
          <button
            aria-label="收起右侧栏"
            className="docs-panel-collapse"
            onClick={() => toggleCollapsed(true)}
            title="收起右侧栏"
            type="button"
          >
            <CaretDoubleRightIcon size={14} weight="bold" aria-hidden="true" />
          </button>
        </div>
      </div>
      <DocsListenControls filePath={context?.filePath} workspaceRoot={context?.workspaceRoot} />
    </>
  );

  if (collapsed) {
    return (
      <div className="fixed top-3.5 right-4 z-30 flex items-center gap-1.5">
        <DocsListenControls
          compact
          filePath={context?.filePath}
          workspaceRoot={context?.workspaceRoot}
        />
        <button
          aria-label="展开右侧栏"
          className="docs-panel-expand !static"
          onClick={() => toggleCollapsed(false)}
          title="展开目录"
          type="button"
        >
          <CaretDoubleLeftIcon size={14} weight="bold" aria-hidden="true" />
          目录
        </button>
      </div>
    );
  }

  return <TOC {...props} header={bar} />;
}
