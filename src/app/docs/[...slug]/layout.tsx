import { RuntimeRefresh } from '@/components/runtime-refresh';
import { DocsProjectSwitcher } from '@/components/docs-project-switcher';
import { DocsSearchRow } from '@/components/docs-search-row';
import { DocsSidebarFolder } from '@/components/docs-sidebar-folder';
import { DocsSidebarItem } from '@/components/docs-sidebar-item';
import { BrandMark } from '@/components/brand-mark';
import { getDocsProject, getLiveDocsProjects, getProjectPageTree } from '@/lib/docs-projects';
import { DocsLayout } from 'fumadocs-ui/layouts/docs';
import { SearchTrigger } from 'fumadocs-ui/layouts/shared/slots/search-trigger';
import type { CSSProperties, ReactNode } from 'react';

import { baseOptions } from '../../layout.config';

export default async function Layout({
  children,
  params,
}: {
  children: ReactNode;
  params: Promise<{ slug?: string[] }>;
}) {
  const { slug } = await params;
  const currentProject = getDocsProject(slug);
  const tree = await getProjectPageTree(currentProject);

  return (
    <DocsLayout
      {...baseOptions}
      slots={{ searchTrigger: { sm: SearchTrigger, full: DocsSearchRow } }}
      links={currentProject ? [] : baseOptions.links}
      tree={tree}
      nav={{
        ...baseOptions.nav,
        title: <BrandMark className="docs-project-home-mark" />,
        children: (
          <DocsProjectSwitcher
            key="docs-project-switcher"
            currentProject={currentProject}
            projects={getLiveDocsProjects()}
          />
        ),
      }}
      sidebar={{
        enabled: true,
        collapsible: true,
        defaultOpenLevel: 0,
        components: {
          Folder: DocsSidebarFolder,
          Item: DocsSidebarItem,
        },
      }}
      containerProps={{
        className: 'docs-whiteboard',
        // fumadocs 用 layout-width 减去侧栏宽度算正文列；左栏折叠时把侧栏宽度加回来，正文铺满不留两侧空白。
        style: {
          '--fd-layout-width': 'calc(100vw - var(--fd-sidebar-col) + var(--fd-sidebar-width))',
        } as CSSProperties,
      }}
    >
      <RuntimeRefresh />
      {children}
    </DocsLayout>
  );
}
