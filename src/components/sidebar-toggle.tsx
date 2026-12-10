'use client';

import { SidebarSimpleIcon } from '@phosphor-icons/react';
import { useEffect } from 'react';

function toggleSidebar() {
  const collapsed = document.documentElement.dataset.sidebarCollapsed === 'true';
  if (collapsed) {
    delete document.documentElement.dataset.sidebarCollapsed;
    try {
      localStorage.removeItem('ym-sidebar-collapsed');
    } catch {
      // localStorage 不可用时静默降级
    }
  } else {
    document.documentElement.dataset.sidebarCollapsed = 'true';
    try {
      localStorage.setItem('ym-sidebar-collapsed', '1');
    } catch {
      // 同上
    }
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return Boolean(target.closest('input, textarea, select, [contenteditable="true"]'));
}

/**
 * 工作台侧边栏收起/展开开关；状态写 localStorage 并镜像到 <html> dataset，由 global.css 生效。
 * 快捷键：在页面非输入区域按 [ 切换收起/展开。
 */
export function SidebarToggle() {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== '[' || event.metaKey || event.ctrlKey || event.altKey) return;
      if (isEditableTarget(event.target)) return;
      toggleSidebar();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <button
      type="button"
      className="hub-sidebar-toggle"
      aria-label="收起或展开侧边栏"
      title="收起 / 展开侧边栏（快捷键 [）"
      onClick={toggleSidebar}
    >
      <SidebarSimpleIcon size={17} weight="bold" aria-hidden="true" />
      <span className="hub-nav-label">收起侧边栏</span>
    </button>
  );
}
