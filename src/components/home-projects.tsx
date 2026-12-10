'use client';

import { FolderOpenIcon, ListBulletsIcon, SquaresFourIcon } from '@phosphor-icons/react';
import Link from 'next/link';
import { useEffect, useState } from 'react';

import {
  AlertDialog,
  AlertDialogClose,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogPopup,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control';
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsPanel, TabsTab } from '@/components/ui/tabs';
import { useLocale, usePick } from '@/components/locale-provider';
import { useArchivedProjectIds } from '@/hooks/use-archived-project-ids';
import { useDeletedProjectIds } from '@/hooks/use-deleted-project-ids';
import { formatDisplayDate } from '@/lib/date-format';
import { parseProjectUpdatedAt } from '@/lib/project-activity';

type ProjectAccent = 'pink' | 'green' | 'blue' | 'yellow';
type ProjectView = 'card' | 'list';
type ActivityFilter = 'all' | '7d' | '30d';

type ProjectDirectoryPreferences = {
  view: ProjectView;
  activity: ActivityFilter;
};

const activityItems: { label: string; value: ActivityFilter }[] = [
  { label: '所有活跃度', value: 'all' },
  { label: '近 7 天活跃', value: '7d' },
  { label: '近 30 天活跃', value: '30d' },
];

const projectPreferencesStorageKey = 'yihuimind.project-directory-preferences';
const defaultProjectPreferences: ProjectDirectoryPreferences = {
  view: 'card',
  activity: 'all',
};
const dayInMilliseconds = 24 * 60 * 60 * 1000;

function isProjectView(value: unknown): value is ProjectView {
  return value === 'card' || value === 'list';
}

function isActivityFilter(value: unknown): value is ActivityFilter {
  return value === 'all' || value === '7d' || value === '30d';
}

function matchesActivityFilter(project: HomeProject, activity: ActivityFilter, now: number) {
  if (activity === 'all') return true;

  const updatedAt = parseProjectUpdatedAt(project.updatedAt, now);
  if (updatedAt === undefined) return false;

  const days = activity === '7d' ? 7 : 30;
  return updatedAt >= now - days * dayInMilliseconds;
}

function useProjectDirectoryPreferences() {
  const [preferences, setPreferences] =
    useState<ProjectDirectoryPreferences>(defaultProjectPreferences);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.has('view') || params.has('activity')) {
        setPreferences({
          view: isProjectView(params.get('view')) ? (params.get('view') as ProjectView) : 'card',
          activity: isActivityFilter(params.get('activity'))
            ? (params.get('activity') as ActivityFilter)
            : 'all',
        });
        return;
      }
      const storedPreferences = window.localStorage.getItem(projectPreferencesStorageKey);
      if (!storedPreferences) return;

      const parsedPreferences = JSON.parse(
        storedPreferences,
      ) as Partial<ProjectDirectoryPreferences>;
      if (isProjectView(parsedPreferences.view) && isActivityFilter(parsedPreferences.activity)) {
        setPreferences(parsedPreferences as ProjectDirectoryPreferences);
      }
    } catch {
      try {
        window.localStorage.removeItem(projectPreferencesStorageKey);
      } catch {
        // Ignore storage access errors and keep the default preferences.
      }
    }
  }, []);

  function updatePreferences(nextPreferences: ProjectDirectoryPreferences) {
    setPreferences(nextPreferences);
    const params = new URLSearchParams(window.location.search);
    params.set('view', nextPreferences.view);
    params.set('activity', nextPreferences.activity);
    window.history.replaceState(null, '', `${window.location.pathname}?${params}`);
    try {
      window.localStorage.setItem(projectPreferencesStorageKey, JSON.stringify(nextPreferences));
    } catch {
      // The controls still work when browser storage is unavailable.
    }
  }

  return { preferences, updatePreferences };
}

export type HomeProject = {
  id: string;
  title: string;
  description: string;
  updatedAt: string;
  accent: ProjectAccent;
  emoji?: string;
  logo?: string;
  href: string;
  docsHref: string;
  outputsHref: string;
  previewDocs: string[];
  createdAt?: string;
  previewDocuments?: ProjectPreviewDocument[];
  archived?: boolean;
  deleted?: boolean;
};

type ProjectPreviewDocument = {
  id: string;
  title: string;
  type: string;
  href: string;
  summary?: string;
  format?: string;
  updatedAt: string;
};

function ProjectCard({
  project,
  archived,
  view = 'card',
  onArchiveChange,
  onDelete,
}: {
  project: HomeProject;
  archived: boolean;
  view?: ProjectView;
  onArchiveChange: (projectId: string, archived: boolean) => void;
  /** 仅归档项目可删除；传入时在操作区展示“删除”按钮。 */
  onDelete?: (project: HomeProject) => void;
}) {
  const locale = useLocale();
  const t = usePick();
  const previewDocuments: ProjectPreviewDocument[] = project.previewDocuments?.length
    ? project.previewDocuments
    : (project.previewDocs ?? []).slice(0, 3).map((title, index) => ({
        id: `${project.id}-preview-${index}`,
        title,
        type: t('项目文档', 'Doc'),
        href: project.href,
        updatedAt: project.updatedAt,
      }));
  const updatedLabel = formatDisplayDate(project.updatedAt, locale);

  return (
    <article className={`hub-project-card ${view === 'list' ? 'hub-project-card-list' : ''}`}>
      <div className="hub-project-card-body">
        <Link className="hub-project-main-link" href={project.href}>
          <span className="hub-project-card-topline">
            {project.logo ? (
              <span className="hub-project-emoji" aria-hidden="true">
                <img className="hub-project-logo" src={project.logo} alt="" />
              </span>
            ) : project.emoji ? (
              <span className="hub-project-emoji" aria-hidden="true">
                {project.emoji}
              </span>
            ) : (
              <span
                className={`hub-project-symbol hub-symbol-${project.accent}`}
                aria-hidden="true"
              />
            )}
            <time className="hub-project-created" dateTime={project.updatedAt}>
              {updatedLabel}
            </time>
          </span>
          <h3>{project.title}</h3>
          <p>{project.description}</p>
        </Link>

        <div className="hub-preview-stack" aria-label={`${project.title} 最近文档`}>
          {previewDocuments.map((document, index) => (
            <Link
              className={`hub-preview-card hub-preview-${index + 1}`}
              data-format={document.format ?? 'markdown'}
              href={document.href}
              key={document.id}
              title={document.title}
            >
              <span className="hub-preview-window" aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <small>{document.type}</small>
              <strong>{document.title}</strong>
              <span>
                {document.summary ??
                  t(
                    `更新于 ${formatDisplayDate(document.updatedAt, locale)}`,
                    `Updated ${formatDisplayDate(document.updatedAt, locale)}`,
                  )}
              </span>
              <em aria-hidden="true" />
              <em aria-hidden="true" />
            </Link>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-1.5 border-border/60 border-t bg-muted/25 px-3.5 py-2.5 in-[.hub-project-card-list]:border-t-0 in-[.hub-project-card-list]:border-l in-[.hub-project-card-list]:bg-transparent in-[.hub-project-card-list]:px-4">
        <Button render={<Link href={project.docsHref} />} size="xs" variant="outline">
          {t('文档', 'Docs')}
        </Button>
        <Button render={<Link href={project.outputsHref} />} size="xs" variant="outline">
          {t('产出物', 'Files')}
        </Button>
        <Button
          className="ml-auto in-[.hub-project-card-list]:ml-0"
          size="xs"
          variant="ghost"
          onClick={() => onArchiveChange(project.id, !archived)}
        >
          {archived ? t('恢复', 'Restore') : t('归档', 'Archive')}
        </Button>
        {onDelete ? (
          <Button size="xs" variant="destructive-outline" onClick={() => onDelete(project)}>
            {t('删除', 'Delete')}
          </Button>
        ) : null}
      </div>
    </article>
  );
}

export function HomeProjectSidebar({ projects }: { projects: HomeProject[] }) {
  const t = usePick();
  const { archivedIds } = useArchivedProjectIds(projects);
  const { deletedIds } = useDeletedProjectIds(projects);
  const archivedIdSet = new Set(archivedIds);
  const deletedIdSet = new Set(deletedIds);

  return (
    <section className="hub-sidebar-section">
      <p className="hub-sidebar-label">{t('近期项目', 'Projects')}</p>
      {projects
        .filter((project) => !archivedIdSet.has(project.id) && !deletedIdSet.has(project.id))
        .map((project) => (
          <Link
            className="hub-sidebar-link"
            href={project.href}
            key={project.id}
            title={project.title}
          >
            <span
              className={
                project.emoji || project.logo
                  ? 'hub-sidebar-emoji'
                  : `hub-dot hub-dot-${project.accent}`
              }
              aria-hidden="true"
            >
              {project.logo ? (
                <img className="hub-sidebar-logo" src={project.logo} alt="" />
              ) : (
                project.emoji
              )}
            </span>
            <span className="hub-sidebar-link-label">{project.title}</span>
          </Link>
        ))}
    </section>
  );
}

export function HomeProjectDirectory({ projects }: { projects: HomeProject[] }) {
  const t = usePick();
  const localizedActivityItems: { label: string; value: ActivityFilter }[] = [
    { label: t('所有活跃度', 'All activity'), value: 'all' },
    { label: t('近 7 天活跃', 'Active 7d'), value: '7d' },
    { label: t('近 30 天活跃', 'Active 30d'), value: '30d' },
  ];
  const {
    archivedIds,
    setProjectArchived,
    error: archiveError,
    saving: archiveSaving,
    status: archiveStatus,
  } = useArchivedProjectIds(projects);
  const {
    deletedIds,
    setProjectDeleted,
    error: deleteError,
    saving: deleteSaving,
    status: deleteStatus,
  } = useDeletedProjectIds(projects);
  const { preferences, updatePreferences } = useProjectDirectoryPreferences();
  const [selectedTab, setSelectedTab] = useState<'recent' | 'archived'>('recent');
  const [pendingDeleteProject, setPendingDeleteProject] = useState<HomeProject | null>(null);

  const archivedIdSet = new Set(archivedIds);
  const deletedIdSet = new Set(deletedIds);
  const activeProjects = projects.filter(
    (project) => !archivedIdSet.has(project.id) && !deletedIdSet.has(project.id),
  );
  const archivedProjects = projects.filter(
    (project) => archivedIdSet.has(project.id) && !deletedIdSet.has(project.id),
  );
  const now = Date.now();
  const filteredActiveProjects = activeProjects.filter((project) =>
    matchesActivityFilter(project, preferences.activity, now),
  );
  const visibleProjects = selectedTab === 'recent' ? filteredActiveProjects : archivedProjects;

  function confirmDeleteProject() {
    if (!pendingDeleteProject) return;
    if (!archivedIdSet.has(pendingDeleteProject.id)) {
      setPendingDeleteProject(null);
      return;
    }
    void setProjectDeleted(pendingDeleteProject.id, true);
    setPendingDeleteProject(null);
  }

  return (
    <section className="hub-section" aria-labelledby="projects-title">
      {archiveError || deleteError ? (
        <p
          className="mb-3 rounded-lg border border-destructive/25 bg-destructive/8 px-3 py-2 text-destructive-foreground text-xs"
          role="alert"
        >
          {archiveError || deleteError}
        </p>
      ) : null}
      {archiveSaving || deleteSaving ? (
        <p className="mb-2 text-muted-foreground text-xs" role="status">
          正在保存…
        </p>
      ) : archiveStatus || deleteStatus ? (
        <p className="mb-2 text-muted-foreground text-xs" role="status">
          {archiveStatus || deleteStatus}
        </p>
      ) : null}

      <div className="hub-section-header hub-project-section-header">
        <h2 id="projects-title">{t('项目', 'Projects')}</h2>
        <span className="hub-project-count">
          {t(
            `${visibleProjects.length} 个项目`,
            `${visibleProjects.length} project${visibleProjects.length === 1 ? '' : 's'}`,
          )}
        </span>
      </div>

      <Tabs
        className="mt-3 gap-3.5"
        value={selectedTab}
        onValueChange={(val) => setSelectedTab((val as 'recent' | 'archived') ?? 'recent')}
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <TabsList aria-label={t('项目分类', 'Project tabs')}>
            <TabsTab value="recent">
              {t('近期项目', 'Active')}
              <Badge
                className="ml-0.5 tabular-nums"
                size="sm"
                variant={selectedTab === 'recent' ? 'default' : 'secondary'}
              >
                {activeProjects.length}
              </Badge>
            </TabsTab>
            <TabsTab value="archived">
              {t('归档项目', 'Archived')}
              <Badge
                className="ml-0.5 tabular-nums"
                size="sm"
                variant={selectedTab === 'archived' ? 'default' : 'secondary'}
              >
                {archivedProjects.length}
              </Badge>
            </TabsTab>
          </TabsList>

          {selectedTab === 'recent' ? (
            <div className="flex flex-wrap items-center gap-2">
              <SegmentedControl
                aria-label={t('视图切换', 'View switcher')}
                role="group"
                size="default"
              >
                <SegmentedControlItem
                  aria-pressed={preferences.view === 'card'}
                  data-checked={preferences.view === 'card' ? '' : undefined}
                  onClick={() => updatePreferences({ ...preferences, view: 'card' })}
                >
                  <SquaresFourIcon size={14} weight="bold" aria-hidden="true" />
                  {t('卡片', 'Cards')}
                </SegmentedControlItem>
                <SegmentedControlItem
                  aria-pressed={preferences.view === 'list'}
                  data-checked={preferences.view === 'list' ? '' : undefined}
                  onClick={() => updatePreferences({ ...preferences, view: 'list' })}
                >
                  <ListBulletsIcon size={14} weight="bold" aria-hidden="true" />
                  {t('列表', 'List')}
                </SegmentedControlItem>
              </SegmentedControl>

              <Select
                items={localizedActivityItems}
                value={preferences.activity}
                onValueChange={(value) => {
                  if (isActivityFilter(value)) {
                    updatePreferences({ ...preferences, activity: value });
                  }
                }}
              >
                <SelectTrigger
                  aria-label={t('活跃度筛选', 'Activity filter')}
                  className="w-auto min-w-[132px]"
                  size="default"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectPopup align="end">
                  {localizedActivityItems.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectPopup>
              </Select>
            </div>
          ) : null}
        </div>

        <TabsPanel value={selectedTab}>
          {visibleProjects.length > 0 ? (
            <div
              className={`hub-project-grid !mt-0 ${
                selectedTab === 'archived' ? 'hub-project-grid-archived' : ''
              } ${
                selectedTab === 'recent' && preferences.view === 'list'
                  ? 'hub-project-grid-list'
                  : ''
              }`}
            >
              {visibleProjects.map((project) => (
                <ProjectCard
                  archived={selectedTab === 'archived'}
                  key={project.id}
                  onArchiveChange={setProjectArchived}
                  onDelete={
                    selectedTab === 'archived'
                      ? (target) => setPendingDeleteProject(target)
                      : undefined
                  }
                  project={project}
                  view={selectedTab === 'recent' ? preferences.view : 'card'}
                />
              ))}
            </div>
          ) : (
            <Empty className="rounded-2xl border border-dashed py-12">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <FolderOpenIcon size={18} weight="bold" />
                </EmptyMedia>
                <EmptyTitle className="text-base">
                  {t('暂无匹配项目', 'No matching projects')}
                </EmptyTitle>
                <EmptyDescription>
                  {selectedTab === 'recent'
                    ? activeProjects.length === 0
                      ? t(
                          '所有项目都已归档，可以在「归档项目」中恢复。',
                          'All projects are archived. Restore them from the Archived tab.',
                        )
                      : preferences.activity === '7d'
                        ? t(
                            '近 7 天没有活跃项目，可切换为「所有活跃度」查看全部。',
                            'No projects updated in the last 7 days. Switch to "All activity" to view all.',
                          )
                        : preferences.activity === '30d'
                          ? t(
                              '近 30 天没有活跃项目，可切换为「所有活跃度」查看全部。',
                              'No projects updated in the last 30 days. Switch to "All activity" to view all.',
                            )
                          : t('暂无项目。', 'No projects yet.')
                    : t('还没有归档项目。', 'No archived projects.')}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}
        </TabsPanel>
      </Tabs>

      <AlertDialog
        open={Boolean(pendingDeleteProject)}
        onOpenChange={(open) => {
          if (!open) setPendingDeleteProject(null);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t(
                `删除项目「${pendingDeleteProject?.title}」？`,
                `Delete project "${pendingDeleteProject?.title}"?`,
              )}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t(
                '删除后该项目会移入侧边栏底部的「回收站」，你可以随时在回收站中将它恢复回归档列表。',
                'This moves the project to Trash in the bottom sidebar. You can restore it anytime.',
              )}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button variant="outline" />}>
              {t('取消', 'Cancel')}
            </AlertDialogClose>
            <Button variant="destructive" onClick={confirmDeleteProject}>
              {t('确认删除', 'Delete')}
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </section>
  );
}
