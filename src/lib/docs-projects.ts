import {
  FileCsvIcon,
  FolderSimpleIcon,
  FileHtmlIcon,
  FileMdIcon,
  FilePdfIcon,
  KanbanIcon,
} from '@phosphor-icons/react/dist/ssr';
import type * as PageTree from 'fumadocs-core/page-tree';
import fsSync from 'node:fs';
import path from 'node:path';
import { createElement, type SVGProps } from 'react';

import projects from '@/data/docs-projects.json';
import homeDirectory from '@/data/home-directory.json';

import {
  getDocumentFormat,
  getLibraryDocument,
  getLiveLibraryDocuments,
  libraryDocuments,
} from './library';
import { source } from './source';
import {
  buildTrashIndex,
  folderPathKey,
  normalizeDocumentUrl,
  trashFingerprint,
  type TrashIndex,
  type TrashRecord,
} from './trash';
import type { SidebarTrashMeta } from './trash-meta';
import { readTrashRecord } from './trash-store';

export type DocsProject = {
  id: string;
  title: string;
  href: string;
  accent: 'blue' | 'green' | 'pink' | 'yellow';
  emoji?: string;
  logo?: string;
  sidebarItems?: DocsProjectSidebarItem[];
  updatedAt?: string;
  archived?: boolean;
  deleted?: boolean;
};

type DocsProjectSidebarItem = {
  name: string;
  url?: string;
  children?: DocsProjectSidebarItem[];
};

const defaultArchivedProjectIds = new Set(
  homeDirectory.recentProjects.filter((project) => project.archived).map((project) => project.id),
);

const defaultDeletedProjectIds = new Set(
  homeDirectory.recentProjects
    .filter((project) => (project as { deleted?: boolean }).deleted)
    .map((project) => project.id),
);

/** 项目最近更新时间：取项目目录下所有文档 updatedAt 的最大值。 */
const projectUpdatedAt = new Map<string, string>();

for (const document of libraryDocuments) {
  // 外链登记（如托管在 R2 的大文件）没有本地 sourcePath，跳过即可。
  const [contentDir, docsDir, projectId] = (document.sourcePath ?? '').split('/');
  if (contentDir !== 'content' || docsDir !== 'docs' || !projectId) continue;
  const current = projectUpdatedAt.get(projectId);
  if (!current || document.updatedAt > current) {
    projectUpdatedAt.set(projectId, document.updatedAt);
  }
}

/** 默认按最近更新时间倒序，切换项目菜单据此把最近使用的项目排在最上面。 */
export const docsProjects = (projects as DocsProject[])
  .map((project) => ({
    ...project,
    updatedAt: projectUpdatedAt.get(project.id),
    archived: defaultArchivedProjectIds.has(project.id),
    deleted: defaultDeletedProjectIds.has(project.id),
  }))
  .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));

const documentsByHref = new Map(libraryDocuments.map((document) => [document.href, document]));

const documentsByNormalizedHref = new Map(
  libraryDocuments.map((document) => [normalizeDocumentUrl(document.href), document]),
);

function getFileIcon(url: string) {
  const iconProps = {
    size: 18,
    weight: 'duotone' as const,
    'aria-hidden': true,
  };
  if (url === '/board' || url.startsWith('/board?')) {
    return createElement(KanbanIcon, iconProps);
  }

  const scopedFileId = url.match(/^\/docs\/[^/]+\/files\/([^/]+)$/)?.[1];
  const document =
    documentsByHref.get(url) ?? (scopedFileId ? getLibraryDocument(scopedFileId) : undefined);

  if (!document) return createElement(FileMdIcon, iconProps);

  switch (getDocumentFormat(document)) {
    case 'markdown':
      return createElement(FileMdIcon, iconProps);
    case 'pdf':
      return createElement(FilePdfIcon, iconProps);
    case 'html':
      return createElement(FileHtmlIcon, iconProps);
    case 'csv':
      return createElement(FileCsvIcon, iconProps);
    case 'excalidraw':
      return createElement(ExcalidrawIcon, iconProps);
    default:
      return createElement(FileMdIcon, iconProps);
  }
}

function ExcalidrawIcon(props: SVGProps<SVGSVGElement>) {
  return createElement(
    'svg',
    {
      ...props,
      viewBox: '0 0 40 40',
      fill: 'none',
      xmlns: 'http://www.w3.org/2000/svg',
    },
    createElement('path', {
      d: 'M39.9 32.89a.33.33 0 0 0-.28-.06c-2.09-3.08-4.77-6-7.34-8.83l-.42-.47a.59.59 0 0 0-.22-.25l-.14-.14a.36.36 0 0 0-.48-.17c-.78.39-1.5.97-2.2 1.53-.92.72-1.84 1.44-2.7 2.25-.38.33-.7.67-.98 1.03-.14.19-.03.36.14.44-.62.61-1.23 1.22-1.84 1.86a.32.32 0 0 0 .03.42l1.09.83c1.53 1.53 4.24 3.61 7.12 5.86l1.28 1 .56.7a.3.3 0 0 0 .39.05l.2.17a.32.32 0 0 0 .39-.06.32.32 0 0 0 .28-.06l5.08-5.53a.31.31 0 0 0 0-.44ZM25.27 30.97c.03.06.07.1.11.14.59.5 1.2 1 1.84 1.56l-2.57-1.95-.42-.28.03-.39c.87-.86 2.35-2.3 3.1-3.03-.81.81-2.43 3.17-2.1 3.95Zm8.77 6.89-2.13-1.61a44.7 44.7 0 0 0-2.62-2.5c1.14.86 2.12 1.61 2.26 1.75 1.12.97 1.06.81 1.82 1.45l.92.66-.25.25ZM1.09 5.75c.05.36.14.72.2 1.06.33 1.83.67 3.5 1.28 4.75l.25.94c.08.36.22.81.36.92 1.43 1.25 3.6 3.11 5.95 4.89a.3.3 0 0 0 .36 0 .3.3 0 0 0 .45.03c2.99-3.31 5.22-6.03 6.81-8.31.11-.11.14-.28.14-.42l.31-.33a.27.27 0 0 0 0-.39c0-.05-.03-.14-.09-.17-.7-.66-1.2-1.13-1.73-1.63-.92-.86-1.87-1.75-3.88-3.75a.3.3 0 0 0-.14-.08c-.56-.2-1.7-.39-3.13-.64C6.09 2.22 3.21 1.72.61.94a.32.32 0 0 0-.28.11l-.22.11c.03.17.03.28.08.48l.12.55.78 3.56Zm9.91-2.06c.17.17.87.83 1.03.98-.72-.34-2.54-1.17-3.38-1.45.84.17 1.99.33 2.35.47ZM1.42 2.31c.42.72.76 3.22 1.09 5.66-.2-.78-.33-1.55-.5-2.28-.25-1.27-.5-2.41-.84-3.41l.25.03ZM39.45 1.33c.03-.11-.56-.61-.36-.64.42-.03.42-.66 0-.66-.56.03-1.15.17-1.68.25-.98.2-1.98.39-2.96.61-2.2.47-4.38.97-6.56 1.56-.67.19-1.42.33-2.06.66-.22.11-.2.33-.08.47l-.7.14a.29.29 0 0 0-.22.34c-1.17 1.55-2.48 3.19-3.9 4.94-1.4 1.61-2.88 3.31-4.36 5.06C11.87 19.67 6.53 25.92.64 31.42a.27.27 0 0 0 .08.44l-.25.22-.2.31a.27.27 0 0 0 .03.39c.11.11.31.11.39-.03a.44.44 0 0 1 .62 0c.33.36.67.72.97 1.03l-.7-.59a.28.28 0 0 0-.39.03.27.27 0 0 0 .03.39l7.43 6.19c.11.11.28.11.39-.03l.17-.16a.3.3 0 0 0 .31-.06c10.05-10.05 18.15-17.64 27.42-24.42a.3.3 0 0 0 .11-.25.3.3 0 0 0 .25-.19c1.7-5.19 2.04-9.81 2.15-12.08a1.8 1.8 0 0 0-.11-1.28ZM21.47 9.5c.45-.5.9-1.03 1.34-1.5-2.87 3.78-7.65 9.58-14.4 16.5 4.6-5.08 9.23-10.33 13.06-15Zm3.32-3.03c-.92 1.2-1.95 2.78-2.82 4.03-2.73 3.94-11.53 13.58-11.72 13.75-2.7 2.58-5.39 5.14-8.04 7.64l-.17.17a.4.4 0 0 1 .03-.56C14.49 19.86 22.03 10.17 25.07 5.92c-.08.19-.14.36-.28.55Zm4.83 5.7c-1.12-.64-1.65-1.64-1.34-2.61l.08-.34c.03-.08.08-.19.14-.28.31-.5.75-.91 1.26-1.16l.08-.03a.33.33 0 0 1 .31-.5c.34 0 1.37.31 1.76.64.11.08.22.19.34.31.14.16.36.44.47.66.06.03.11.31.2.45.05.22.11.47.08.69a2.7 2.7 0 0 1-.36 1.03l-.09.11c-.14.22-.33.42-.53.56-.64.44-1.37.58-2.09.39l-.28-.11Z',
      fill: 'currentColor',
    }),
  );
}

function addFileIcons(node: PageTree.Node): PageTree.Node {
  if (node.type === 'page') {
    return {
      ...node,
      icon: getFileIcon(node.url),
    };
  }

  if (node.type === 'folder') {
    return {
      ...node,
      icon:
        node.icon ??
        createElement(FolderSimpleIcon, {
          size: 18,
          weight: 'fill',
          className: 'ym-folder-icon',
          'aria-hidden': true,
        }),
      index: node.index ? (addFileIcons(node.index) as PageTree.Item) : undefined,
      children: node.children.map(addFileIcons),
    };
  }

  return node;
}

function nodeContainsUrl(node: PageTree.Node, prefix: string): boolean {
  if (node.type === 'page') {
    return node.url === prefix || node.url.startsWith(`${prefix}/`);
  }

  if (node.type === 'folder') {
    return Boolean(
      (node.index && nodeContainsUrl(node.index, prefix)) ||
        node.children.some((child) => nodeContainsUrl(child, prefix)),
    );
  }

  return false;
}

let cachedProjectsMtime = -1;
let cachedLiveProjects: DocsProject[] = docsProjects;

export function getLiveDocsProjects(): DocsProject[] {
  try {
    const filePath = path.join(
      path.resolve(/* turbopackIgnore: true */ process.cwd()),
      'src/data/docs-projects.json',
    );
    const stat = fsSync.statSync(filePath);
    if (stat.mtimeMs !== cachedProjectsMtime) {
      const parsed = JSON.parse(fsSync.readFileSync(filePath, 'utf8')) as DocsProject[];
      if (Array.isArray(parsed)) {
        const latestByProject = new Map<string, string>();
        for (const doc of getLiveLibraryDocuments()) {
          const [cDir, dDir, pId] = (doc.sourcePath ?? '').split('/');
          if (cDir !== 'content' || dDir !== 'docs' || !pId) continue;
          const cur = latestByProject.get(pId);
          if (!cur || doc.updatedAt > cur) latestByProject.set(pId, doc.updatedAt);
        }
        cachedProjectsMtime = stat.mtimeMs;
        cachedLiveProjects = parsed
          .map((project) => ({
            ...project,
            updatedAt: latestByProject.get(project.id),
            archived: defaultArchivedProjectIds.has(project.id),
            deleted: defaultDeletedProjectIds.has(project.id),
          }))
          .sort((a, b) => (b.updatedAt ?? '').localeCompare(a.updatedAt ?? ''));
      }
    }
  } catch {
    // Fallback to build-time docsProjects.
  }
  return cachedLiveProjects;
}

export function getDocsProject(slug?: string[]) {
  const projectId = slug?.[0];
  return getLiveDocsProjects().find((project) => project.id === projectId);
}

function withTrashMeta<TNode extends PageTree.Node>(node: TNode, meta: SidebarTrashMeta) {
  return { ...node, ymTrash: meta } as TNode;
}

function getNodeName(node: PageTree.Node) {
  if (typeof node.name === 'string') return node.name;
  if (node.type === 'folder') return node.$ref?.folder ?? '';
  return node.type === 'page' ? node.url : '';
}

/** 项目在页面树里的原始节点：物理目录 + docs-projects.json 里的虚拟侧边栏。 */
function buildProjectChildren(project: DocsProject): PageTree.Node[] {
  const projectPrefix = `/docs/${project.id}`;
  const toPageTreeNode = (item: DocsProjectSidebarItem): PageTree.Node =>
    item.children
      ? { type: 'folder', name: item.name, children: item.children.map(toPageTreeNode) }
      : { type: 'page', name: item.name, url: item.url! };
  const sidebarItems: PageTree.Node[] = (project.sidebarItems ?? []).map(toPageTreeNode);
  const projectNode = source.pageTree.children.find((node) => nodeContainsUrl(node, projectPrefix));

  if (!projectNode) return sidebarItems;

  if (projectNode.type === 'folder') {
    const baseNodes: PageTree.Node[] = [
      ...(projectNode.index ? [projectNode.index] : []),
      ...projectNode.children,
    ];
    const existingUrls = collectPageUrls(baseNodes, new Set<string>());
    const filterDupes = (nodes: PageTree.Node[]): PageTree.Node[] =>
      nodes.flatMap((node): PageTree.Node[] => {
        if (node.type === 'page') {
          return existingUrls.has(normalizeDocumentUrl(node.url)) ? [] : [node];
        }
        if (node.type === 'folder') {
          const children = filterDupes(node.children);
          return children.length ? [{ ...node, children }] : [];
        }
        return [node];
      });
    return [...baseNodes, ...filterDupes(sidebarItems)];
  }

  return [projectNode, ...sidebarItems];
}

type TrashWalk = {
  project: DocsProject;
  index: TrashIndex;
  /** 原文件夹已经找不到、需要挂到项目根目录的文档。 */
  lifted: PageTree.Node[];
};

/**
 * 按回收站记录裁剪页面树：
 * - 被删除的文档 / 文件夹整个隐藏（文件夹连同子树一起）；
 * - 还原时原文件夹已消失的文档，从原位置提出来挂到项目根目录。
 *
 * 即使文件夹自身被隐藏也要继续往下走，否则藏在里面的「已还原到根目录」的文档会跟着消失。
 */
function applyTrashToNodes(
  nodes: PageTree.Node[],
  parentPath: string[],
  walk: TrashWalk,
): PageTree.Node[] {
  return nodes.flatMap((node): PageTree.Node[] => {
    if (node.type === 'page') {
      const url = normalizeDocumentUrl(node.url);
      if (walk.index.hiddenDocumentUrls.has(url)) return [];

      const meta: SidebarTrashMeta = {
        kind: 'document',
        title: getNodeName(node),
        projectId: walk.project.id,
        projectTitle: walk.project.title,
        folderPath: parentPath,
        url: node.url,
        documentId: documentsByNormalizedHref.get(url)?.id,
      };

      if (parentPath.length > 0 && walk.index.relocatedDocumentUrls.has(url)) {
        walk.lifted.push(withTrashMeta(node, { ...meta, folderPath: [] }));
        return [];
      }

      return [withTrashMeta(node, meta)];
    }

    if (node.type === 'folder') {
      const folderPath = [...parentPath, getNodeName(node)];
      const folderKey = folderPathKey(walk.project.id, folderPath);
      const children = applyTrashToNodes(node.children, folderPath, walk);
      const index = node.index
        ? (applyTrashToNodes([node.index], folderPath, walk)[0] as PageTree.Item | undefined)
        : undefined;

      if (walk.index.hiddenFolderKeys.has(folderKey)) return [];

      // 文件夹的身份始终是它在页面树里的原始路径，即使被搬到根目录显示也不变。
      const folder = withTrashMeta(
        { ...node, index, children },
        {
          kind: 'folder',
          title: getNodeName(node),
          projectId: walk.project.id,
          projectTitle: walk.project.title,
          folderPath,
        },
      );

      if (parentPath.length > 0 && walk.index.relocatedFolderKeys.has(folderKey)) {
        walk.lifted.push(folder);
        return [];
      }

      return [folder];
    }

    return [node];
  });
}

function getVisibleProjectChildren(project: DocsProject, index: TrashIndex) {
  const walk: TrashWalk = { project, index, lifted: [] };
  const children = applyTrashToNodes(buildProjectChildren(project), [], walk);
  return [...children, ...walk.lifted];
}

export async function getProjectPageTree(project?: DocsProject): Promise<PageTree.Root> {
  if (!project) {
    return {
      ...source.pageTree,
      name: '项目空间',
      fallback: undefined,
      children: source.pageTree.children.filter(
        (node) => node.type === 'page' && node.url === '/docs',
      ),
    };
  }

  const record = await readTrashRecord();

  return {
    ...source.pageTree,
    // $id 是 fumadocs 缓存页面树的键：项目和回收站内容一变，侧边栏才会重新渲染。
    $id: `${project.id}:${trashFingerprint(record)}`,
    name: project.title,
    fallback: undefined,
    children: getVisibleProjectChildren(project, buildTrashIndex(record)).map(addFileIcons),
  };
}

function collectPageUrls(nodes: PageTree.Node[], urls: Set<string>) {
  for (const node of nodes) {
    if (node.type === 'page') urls.add(normalizeDocumentUrl(node.url));
    if (node.type === 'folder') {
      if (node.index) urls.add(normalizeDocumentUrl(node.index.url));
      collectPageUrls(node.children, urls);
    }
  }
  return urls;
}

function collectFolderPaths(
  nodes: PageTree.Node[],
  parentPath: string[],
  paths: Set<string>,
  projectId: string,
) {
  for (const node of nodes) {
    if (node.type !== 'folder') continue;
    const folderPath = [...parentPath, getNodeName(node)];
    paths.add(folderPathKey(projectId, folderPath));
    collectFolderPaths(node.children, folderPath, paths, projectId);
  }
  return paths;
}

/** 项目里当前还看得见的文件夹路径，还原文档时用它判断原文件夹是否还在。 */
export function listVisibleFolderKeys(project: DocsProject, record: TrashRecord) {
  return collectFolderPaths(
    getVisibleProjectChildren(project, buildTrashIndex(record)),
    [],
    new Set<string>(),
    project.id,
  );
}

/**
 * 所有被回收站藏起来的文档地址（含被删文件夹里的文档），
 * 供文档库 / 首页 / 搜索这些不走页面树的列表复用。
 */
export async function getHiddenDocumentUrls() {
  const record = await readTrashRecord();
  const index = buildTrashIndex(record);
  const hidden = new Set(index.hiddenDocumentUrls);

  for (const project of docsProjects) {
    const allUrls = collectPageUrls(buildProjectChildren(project), new Set<string>());
    const visibleUrls = collectPageUrls(
      getVisibleProjectChildren(project, index),
      new Set<string>(),
    );

    for (const url of allUrls) {
      if (!visibleUrls.has(url)) hidden.add(url);
    }
  }

  return hidden;
}
