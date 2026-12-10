'use client';

import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';

const storageKey = 'ym-docs-right-width';
const layoutId = 'nd-docs-layout';

export const RIGHT_PANEL_DEFAULT_WIDTH = 360;
export const RIGHT_PANEL_MIN_WIDTH = 280;
export const RIGHT_PANEL_MAX_WIDTH = 720;

function clampWidth(value: number) {
  return Math.min(RIGHT_PANEL_MAX_WIDTH, Math.max(RIGHT_PANEL_MIN_WIDTH, Math.round(value)));
}

/** 把列宽写到 fumadocs 布局容器的 CSS 变量上，目录和 Harness 面板共用这一列。 */
function applyWidth(width: number | null) {
  const layout = document.getElementById(layoutId);
  if (!layout) return;
  if (width === null) layout.style.removeProperty('--fd-toc-width');
  else layout.style.setProperty('--fd-toc-width', `${width}px`);
}

function readStoredWidth(): number | null {
  try {
    const raw = window.localStorage.getItem(storageKey);
    const parsed = raw === null ? Number.NaN : Number(raw);
    return Number.isFinite(parsed) ? clampWidth(parsed) : null;
  } catch {
    return null;
  }
}

/**
 * 右侧栏左边缘的拖拽条：拖动改列宽（280–720px），双击恢复默认，宽度记在 localStorage。
 * 放在 #nd-toc 里，aside 本身是 sticky（已定位），所以可以绝对定位铺满整条左边缘。
 */
export function DocsPanelResizer() {
  const dragging = useRef<{ startX: number; startWidth: number } | null>(null);

  useEffect(() => {
    applyWidth(readStoredWidth());
  }, []);

  const handlePointerDown = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    const aside = document.getElementById('nd-toc');
    if (!aside) return;
    event.preventDefault();
    dragging.current = { startX: event.clientX, startWidth: aside.getBoundingClientRect().width };
    event.currentTarget.setPointerCapture(event.pointerId);
    document.body.classList.add('docs-panel-resizing');
  }, []);

  const handlePointerMove = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragging.current;
    if (!state) return;
    // 往左拖变宽，往右拖变窄。
    applyWidth(clampWidth(state.startWidth + (state.startX - event.clientX)));
  }, []);

  const finishDrag = useCallback((event: ReactPointerEvent<HTMLDivElement>) => {
    const state = dragging.current;
    if (!state) return;
    dragging.current = null;
    document.body.classList.remove('docs-panel-resizing');
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
    const width = clampWidth(state.startWidth + (state.startX - event.clientX));
    applyWidth(width);
    try {
      window.localStorage.setItem(storageKey, String(width));
    } catch {
      // 忽略存储失败，本次会话内仍然生效。
    }
  }, []);

  const reset = useCallback(() => {
    applyWidth(null);
    try {
      window.localStorage.removeItem(storageKey);
    } catch {
      // 忽略
    }
  }, []);

  return (
    <div
      aria-label="拖动调整右侧栏宽度，双击恢复默认"
      aria-orientation="vertical"
      className="docs-panel-resizer"
      onDoubleClick={reset}
      onPointerCancel={finishDrag}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={finishDrag}
      role="separator"
      title="拖动调整宽度，双击恢复默认"
    />
  );
}
