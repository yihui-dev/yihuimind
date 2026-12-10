'use client';

import { createContext, useContext, type ReactNode } from 'react';

export type DocsPageContextValue = {
  /** 当前文档相对仓库根目录的路径（MDX 页面或登记的本地文件）。 */
  filePath?: string;
  fileTitle?: string;
  projectId?: string;
  /** 仓库根目录绝对路径，Harness 新会话以它为工作目录。 */
  workspaceRoot: string;
};

const DocsPageContext = createContext<DocsPageContextValue | null>(null);

/** 把服务端算好的文件路径带给右侧栏里的客户端组件（Harness 面板、外部应用打开菜单）。 */
export function DocsPageProvider({
  value,
  children,
}: {
  value: DocsPageContextValue;
  children: ReactNode;
}) {
  return <DocsPageContext.Provider value={value}>{children}</DocsPageContext.Provider>;
}

export function useDocsPageContext() {
  return useContext(DocsPageContext);
}
