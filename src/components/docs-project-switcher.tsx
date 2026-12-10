'use client';

import { Menu } from '@base-ui/react/menu';
import { CaretDownIcon, CheckIcon, FolderSimpleIcon } from '@phosphor-icons/react';
import Link from 'next/link';

import { useArchivedProjectIds } from '@/hooks/use-archived-project-ids';
import { useDeletedProjectIds } from '@/hooks/use-deleted-project-ids';
import { useRecentProjectIds } from '@/hooks/use-recent-project-ids';
import type { DocsProject } from '@/lib/docs-projects';

export function DocsProjectSwitcher({
  currentProject,
  projects,
}: {
  currentProject?: DocsProject;
  projects: DocsProject[];
}) {
  const { archivedIds } = useArchivedProjectIds(projects);
  const { deletedIds } = useDeletedProjectIds(projects);
  const archivedIdSet = new Set(archivedIds);
  const deletedIdSet = new Set(deletedIds);
  const recentVisits = useRecentProjectIds(currentProject?.id);
  // 排序稳定：有本机访问记录的按最近访问倒序排在前面，其余保留传入的「最近更新」顺序。
  const visibleProjects = projects
    .filter((project) => !archivedIdSet.has(project.id) && !deletedIdSet.has(project.id))
    .sort((a, b) => (recentVisits[b.id] ?? 0) - (recentVisits[a.id] ?? 0));

  return (
    <nav className="docs-project-nav" aria-label="项目导航">
      <span className="docs-project-nav-separator" aria-hidden="true">
        /
      </span>
      <Menu.Root>
        <Menu.Trigger
          className="docs-project-switcher-trigger"
          aria-label={currentProject ? `切换项目，当前项目：${currentProject.title}` : '选择项目'}
        >
          <ProjectMark project={currentProject} />
          <span className="docs-project-switcher-name">{currentProject?.title ?? '选择项目'}</span>
          <CaretDownIcon
            className="docs-project-switcher-caret"
            size={14}
            weight="bold"
            aria-hidden="true"
          />
        </Menu.Trigger>
        <Menu.Portal className="docs-project-switcher-portal">
          <Menu.Positioner
            className="docs-project-switcher-positioner"
            sideOffset={7}
            align="start"
            collisionPadding={14}
          >
            <Menu.Popup className="docs-project-switcher-popup">
              <Menu.Group>
                <Menu.GroupLabel className="docs-project-switcher-label">切换项目</Menu.GroupLabel>
                <div className="docs-project-switcher-list">
                  {visibleProjects.map((project) => {
                    const active = project.id === currentProject?.id;

                    return (
                      <Menu.LinkItem
                        key={project.id}
                        className="docs-project-switcher-item"
                        render={<Link href={project.href} />}
                        label={project.title}
                        closeOnClick
                        aria-current={active ? 'page' : undefined}
                      >
                        <ProjectMark project={project} />
                        <span>{project.title}</span>
                        {active ? (
                          <CheckIcon
                            className="docs-project-switcher-check"
                            size={15}
                            weight="bold"
                            aria-hidden="true"
                          />
                        ) : null}
                      </Menu.LinkItem>
                    );
                  })}
                </div>
              </Menu.Group>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
    </nav>
  );
}

function ProjectMark({ project }: { project?: DocsProject }) {
  return (
    <span
      className={`docs-project-mark docs-project-mark-${project?.accent ?? 'blue'}`}
      aria-hidden="true"
    >
      {project?.logo ? (
        <img className="docs-project-mark-logo" src={project.logo} alt="" />
      ) : (
        (project?.emoji ?? <FolderSimpleIcon size={14} weight="fill" />)
      )}
    </span>
  );
}
