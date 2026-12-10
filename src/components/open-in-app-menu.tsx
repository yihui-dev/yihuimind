'use client';

import { Menu } from '@base-ui/react/menu';
import {
  CaretDownIcon,
  CodeIcon,
  CursorIcon,
  DiamondIcon,
  FolderSimpleIcon,
} from '@phosphor-icons/react';
import { useEffect, useState, type ReactNode } from 'react';

export type OpenInApp = 'finder' | 'obsidian' | 'cursor' | 'vscode';

const apps: { id: OpenInApp; label: string; fallback: ReactNode }[] = [
  {
    id: 'finder',
    label: '访达',
    fallback: <FolderSimpleIcon size={16} weight="fill" aria-hidden="true" />,
  },
  {
    id: 'obsidian',
    label: 'Obsidian',
    fallback: <DiamondIcon size={16} weight="fill" aria-hidden="true" />,
  },
  {
    id: 'cursor',
    label: 'Cursor',
    fallback: <CursorIcon size={16} weight="fill" aria-hidden="true" />,
  },
  {
    id: 'vscode',
    label: 'VS Code',
    fallback: <CodeIcon size={16} weight="bold" aria-hidden="true" />,
  },
];

const storageKey = 'ym-open-in-app';

function isOpenInApp(value: unknown): value is OpenInApp {
  return apps.some((app) => app.id === value);
}

/** 真实的本机应用图标（由 /api/workspace/app-icon 从 .app 里取），取不到时回退到通用图标。 */
function AppIcon({ app, fallback, size }: { app: OpenInApp; fallback: ReactNode; size: number }) {
  const [failed, setFailed] = useState(false);
  if (failed) return <span className="open-in-app-glyph">{fallback}</span>;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      alt=""
      aria-hidden="true"
      className="open-in-app-icon"
      height={size}
      onError={() => setFailed(true)}
      src={`/api/workspace/app-icon/${app}`}
      width={size}
    />
  );
}

/**
 * 「用外部应用打开当前文档」的分体按钮：左半边直接用上次选的应用打开，右半边展开应用列表。
 * 只在本机 macOS 有效（接口会校验来源和平台）。
 */
export function OpenInAppMenu({ path, className = '' }: { path: string; className?: string }) {
  const [preferred, setPreferred] = useState<OpenInApp>('finder');
  const [status, setStatus] = useState('');
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    void fetch('/api/workspace/capabilities')
      .then((response) => response.json())
      .then((data) => setAvailable(data.localApps === true))
      .catch(() => setAvailable(false));
  }, []);

  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(storageKey);
      if (isOpenInApp(stored)) setPreferred(stored);
    } catch {
      // 无法读取本地偏好时保持默认。
    }
  }, []);

  async function openWith(app: OpenInApp) {
    setPreferred(app);
    try {
      window.localStorage.setItem(storageKey, app);
    } catch {
      // 忽略存储失败。
    }
    const label = apps.find((item) => item.id === app)?.label ?? app;
    setStatus(`正在用${label}打开…`);
    try {
      const response = await fetch('/api/workspace/open', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path, app }),
      });
      const body = (await response.json()) as { error?: string };
      setStatus(response.ok ? `已在${label}中打开` : (body.error ?? `无法用${label}打开`));
    } catch {
      setStatus(`当前环境无法用${label}打开`);
    }
    window.setTimeout(() => setStatus(''), 2400);
  }

  const current = apps.find((app) => app.id === preferred) ?? apps[0];

  if (!available) return null;

  return (
    <div className={`open-in-app ${className}`} title={status || path}>
      <button
        aria-label={`用${current.label}打开当前文档`}
        className="open-in-app-main"
        onClick={() => void openWith(current.id)}
        type="button"
      >
        <AppIcon app={current.id} fallback={current.fallback} size={20} />
      </button>
      <Menu.Root>
        <Menu.Trigger aria-label="选择打开方式" className="open-in-app-caret">
          <CaretDownIcon size={12} weight="bold" aria-hidden="true" />
        </Menu.Trigger>
        <Menu.Portal className="file-actions-portal">
          <Menu.Positioner
            className="file-actions-positioner"
            sideOffset={6}
            align="end"
            collisionPadding={12}
          >
            <Menu.Popup className="file-actions-popup open-in-app-popup">
              {apps.map((app) => (
                <Menu.Item
                  className="file-actions-item open-in-app-item"
                  key={app.id}
                  onClick={() => void openWith(app.id)}
                  closeOnClick
                >
                  <AppIcon app={app.id} fallback={app.fallback} size={22} />
                  <span>{app.label}</span>
                </Menu.Item>
              ))}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      {status ? (
        <span className="open-in-app-status" role="status">
          {status}
        </span>
      ) : null}
    </div>
  );
}
