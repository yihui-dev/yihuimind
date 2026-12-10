'use client';

import { Menu } from '@base-ui/react/menu';
import {
  CaretDownIcon,
  ClipboardTextIcon,
  DownloadSimpleIcon,
  FileTextIcon,
  FolderOpenIcon,
  LinkSimpleIcon,
} from '@phosphor-icons/react';
import { useState } from 'react';

export function FileActionsMenu({
  id,
  rawUrl,
  absolutePath,
  relativePath,
  fileName,
}: {
  id: string;
  rawUrl: string;
  absolutePath: string;
  relativePath: string;
  fileName: string;
}) {
  const [status, setStatus] = useState<string>('');

  const copy = async (value: string, label: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setStatus(`已复制${label}`);
    } catch {
      setStatus('复制失败，请重试');
    }
  };

  const revealInFinder = async () => {
    setStatus('正在打开 Finder…');
    try {
      const response = await fetch(`/api/files/${encodeURIComponent(id)}/reveal`, {
        method: 'POST',
      });
      const result = (await response.json()) as { error?: string };
      setStatus(response.ok ? '已在 Finder 中打开' : (result.error ?? '无法打开 Finder'));
    } catch {
      setStatus('当前环境无法打开 Finder');
    }
  };

  return (
    <Menu.Root
      onOpenChange={(open) => {
        if (open) setStatus('');
      }}
    >
      <Menu.Trigger className="file-actions-trigger">
        <DownloadSimpleIcon size={16} weight="bold" aria-hidden="true" />
        <span>下载原文件</span>
        <CaretDownIcon className="file-actions-caret" size={13} weight="bold" aria-hidden="true" />
      </Menu.Trigger>
      <Menu.Portal className="file-actions-portal">
        <Menu.Positioner
          className="file-actions-positioner"
          sideOffset={7}
          align="end"
          collisionPadding={12}
        >
          <Menu.Popup className="file-actions-popup">
            <Menu.LinkItem
              className="file-actions-item"
              render={<a href={rawUrl} download />}
              closeOnClick
            >
              <DownloadSimpleIcon size={16} weight="bold" aria-hidden="true" />
              <span>下载原文件</span>
            </Menu.LinkItem>
            <div className="file-actions-separator" role="separator" />
            <Menu.Item
              className="file-actions-item"
              onClick={() => copy(absolutePath, '绝对地址')}
              closeOnClick={false}
            >
              <ClipboardTextIcon size={16} weight="bold" aria-hidden="true" />
              <span>复制绝对地址</span>
            </Menu.Item>
            <Menu.Item
              className="file-actions-item"
              onClick={() => copy(relativePath, '相对地址')}
              closeOnClick={false}
            >
              <LinkSimpleIcon size={16} weight="bold" aria-hidden="true" />
              <span>复制相对地址</span>
            </Menu.Item>
            <Menu.Item
              className="file-actions-item"
              onClick={() => copy(fileName, '文件名')}
              closeOnClick={false}
            >
              <FileTextIcon size={16} weight="bold" aria-hidden="true" />
              <span>复制文件名</span>
            </Menu.Item>
            <Menu.Item className="file-actions-item" onClick={revealInFinder} closeOnClick={false}>
              <FolderOpenIcon size={16} weight="bold" aria-hidden="true" />
              <span>在 Finder 中打开</span>
            </Menu.Item>
            {status ? (
              <p className="file-actions-status" role="status">
                {status}
              </p>
            ) : null}
          </Menu.Popup>
        </Menu.Positioner>
      </Menu.Portal>
    </Menu.Root>
  );
}
