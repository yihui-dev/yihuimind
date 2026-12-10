/**
 * 侧边栏节点上挂的删除信息。
 *
 * 页面树在服务端构建时把它写进节点，客户端组件读出来就知道
 * 「删的是哪个项目、哪条文件夹路径下的东西」，不用再自己推断层级。
 * 单独放一个文件是为了让客户端组件不必去 import 带 node:fs 的 docs-projects。
 */
export type SidebarTrashMeta = {
  kind: 'document' | 'folder';
  title: string;
  projectId: string;
  projectTitle: string;
  /** document：所在文件夹路径（空数组 = 项目根目录）；folder：含自身的完整路径。 */
  folderPath: string[];
  url?: string;
  documentId?: string;
};

export function getSidebarTrashMeta(node: unknown): SidebarTrashMeta | undefined {
  return (node as { ymTrash?: SidebarTrashMeta } | null)?.ymTrash;
}
