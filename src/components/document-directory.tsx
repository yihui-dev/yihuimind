'use client';

import {
  FileCsvIcon,
  FileHtmlIcon,
  FileIcon,
  FileMdIcon,
  FilePdfIcon,
  FilesIcon,
  ListBulletsIcon,
  MagnifyingGlassIcon,
  SquaresFourIcon,
} from '@phosphor-icons/react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control';
import {
  Select,
  SelectItem,
  SelectPopup,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Tabs, TabsList, TabsPanel, TabsTab } from '@/components/ui/tabs';
import { formatChineseDate } from '@/lib/date-format';
import { parseProjectUpdatedAt } from '@/lib/project-activity';

import styles from './document-directory.module.css';

type DocumentView = 'card' | 'list';
type ActivityFilter = 'all' | '7d' | '30d';
type CategoryTab = 'all' | 'markdown' | 'outputs';
export type ProjectAccent = 'pink' | 'green' | 'blue' | 'yellow';

export type DirectoryDocument = {
  id: string;
  title: string;
  project: string;
  projectHref?: string;
  projectLogo?: string;
  projectEmoji?: string;
  projectAccent: ProjectAccent;
  type: string;
  href: string;
  summary?: string;
  format: string;
  createdAt: string;
  updatedAt: string;
  fixed?: boolean;
};

type DocumentDirectoryPreferences = {
  view: DocumentView;
  activity: ActivityFilter;
};

const activityItems: { label: string; value: ActivityFilter }[] = [
  { label: '所有活跃度', value: 'all' },
  { label: '近 7 天活跃', value: '7d' },
  { label: '近 30 天活跃', value: '30d' },
];

const preferencesStorageKey = 'yihuimind.document-directory-preferences';
const legacyViewStorageKey = 'yihuimind:document-directory-view';
const defaultPreferences: DocumentDirectoryPreferences = {
  view: 'card',
  activity: 'all',
};
const dayInMilliseconds = 24 * 60 * 60 * 1000;
const pageSize = 60;

function isDocumentView(value: unknown): value is DocumentView {
  return value === 'card' || value === 'list';
}

function isActivityFilter(value: unknown): value is ActivityFilter {
  return value === 'all' || value === '7d' || value === '30d';
}

function matchesActivityFilter(document: DirectoryDocument, activity: ActivityFilter, now: number) {
  if (activity === 'all' || document.fixed) return true;
  const updatedAt = parseProjectUpdatedAt(document.updatedAt, now);
  if (updatedAt === undefined) return false;
  const days = activity === '7d' ? 7 : 30;
  return updatedAt >= now - days * dayInMilliseconds;
}

function formatShortLabel(format: string) {
  if (format === 'markdown') return 'MD';
  if (format === 'excalidraw') return 'DRAW';
  return format.toUpperCase();
}

export function DocumentDirectory({
  documents,
  pagination,
}: {
  documents: DirectoryDocument[];
  pagination?: {
    page: number;
    pageSize: number;
    total: number;
    projects: { id: string; title: string }[];
  };
}) {
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [preferences, setPreferences] = useState<DocumentDirectoryPreferences>(defaultPreferences);
  const [selectedTab, setSelectedTab] = useState<CategoryTab>('all');
  const [selectedProject, setSelectedProject] = useState<string>('all');
  const [visibleCount, setVisibleCount] = useState<number>(pageSize);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);

  function navigate(changes: Record<string, string>) {
    const params = new URLSearchParams(window.location.search);
    for (const [key, value] of Object.entries(changes)) {
      if (value && value !== 'all') params.set(key, value);
      else params.delete(key);
    }
    if (!('page' in changes)) params.delete('page');
    router.push(`/docs?${params}`);
  }

  useEffect(() => {
    if (!pagination) return;
    const params = new URLSearchParams(window.location.search);
    setSelectedProject(params.get('project') ?? 'all');
    setSelectedTab((params.get('category') ?? 'all') as CategoryTab);
    setSearch(params.get('q') ?? '');
    setPreferences((current) => ({
      ...current,
      activity: (params.get('activity') ?? 'all') as ActivityFilter,
      view: (params.get('view') ?? current.view) as DocumentView,
    }));
  }, [pagination?.page, documents]);

  useEffect(() => {
    if (pagination) return;
    try {
      const stored = window.localStorage.getItem(preferencesStorageKey);
      if (stored) {
        const parsed = JSON.parse(stored) as Partial<DocumentDirectoryPreferences>;
        setPreferences({
          view: isDocumentView(parsed.view) ? parsed.view : 'card',
          activity: isActivityFilter(parsed.activity) ? parsed.activity : 'all',
        });
        return;
      }
      const legacyView = window.localStorage.getItem(legacyViewStorageKey);
      if (isDocumentView(legacyView)) {
        setPreferences((prev) => ({ ...prev, view: legacyView }));
      }
    } catch {
      // Ignore browser storage errors and keep defaults.
    }
  }, []);

  const updatePreferences = (next: DocumentDirectoryPreferences) => {
    setPreferences(next);
    if (pagination) navigate({ activity: next.activity, view: next.view });
    setVisibleCount(pageSize);
    try {
      window.localStorage.setItem(preferencesStorageKey, JSON.stringify(next));
      window.localStorage.setItem(legacyViewStorageKey, next.view);
    } catch {
      // Controls continue working when storage is unavailable.
    }
  };

  const projectOptions = useMemo(() => {
    if (pagination) {
      return pagination.projects.map((item) => ({
        name: item.title,
        count: null,
      }));
    }
    const counts = new Map<string, number>();
    for (const doc of documents) {
      counts.set(doc.project, (counts.get(doc.project) ?? 0) + 1);
    }
    return [...counts.entries()].map(([name, count]) => ({ name, count }));
  }, [documents, pagination]);

  const projectSelectItems = useMemo(
    () => [
      { label: '所有项目', value: 'all' },
      ...projectOptions.map((project) => ({
        label: project.count === null ? project.name : `${project.name}（${project.count}）`,
        value: project.name,
      })),
    ],
    [projectOptions],
  );

  const baseFilteredDocuments = useMemo(() => {
    if (pagination) return documents;
    const now = Date.now();
    return documents.filter((doc) => {
      if (selectedProject !== 'all' && doc.project !== selectedProject) {
        return false;
      }
      return matchesActivityFilter(doc, preferences.activity, now);
    });
  }, [documents, selectedProject, preferences.activity, pagination]);

  const tabCounts = useMemo(() => {
    let markdown = 0;
    let outputs = 0;
    for (const doc of baseFilteredDocuments) {
      if (doc.format === 'markdown') markdown += 1;
      else outputs += 1;
    }
    return {
      all: baseFilteredDocuments.length,
      markdown,
      outputs,
    };
  }, [baseFilteredDocuments]);

  const visibleDocuments = useMemo(() => {
    if (pagination) return documents;
    if (selectedTab === 'markdown') {
      return baseFilteredDocuments.filter((doc) => doc.format === 'markdown');
    }
    if (selectedTab === 'outputs') {
      return baseFilteredDocuments.filter((doc) => doc.format !== 'markdown');
    }
    return baseFilteredDocuments;
  }, [baseFilteredDocuments, selectedTab, pagination, documents]);

  const renderedDocuments = useMemo(
    () => visibleDocuments.slice(0, visibleCount),
    [visibleDocuments, visibleCount],
  );
  const hasMore = visibleCount < visibleDocuments.length;

  useEffect(() => {
    const node = loadMoreRef.current;
    if (!node || !hasMore) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleCount((current) => Math.min(current + pageSize, visibleDocuments.length));
        }
      },
      { rootMargin: '320px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMore, visibleDocuments.length]);

  return (
    <section className="hub-section hub-section-first" aria-labelledby="document-directory-title">
      <div className="hub-section-header hub-project-section-header">
        <h2 id="document-directory-title">全部文件</h2>
        <span className="hub-project-count">
          {pagination?.total ?? visibleDocuments.length} 个文件
        </span>
      </div>

      {pagination ? (
        <form
          className="mt-3 flex flex-wrap items-center gap-2"
          onSubmit={(event) => {
            event.preventDefault();
            navigate({ q: search });
          }}
        >
          <div className="relative min-w-[240px] max-w-sm flex-1">
            <Input
              aria-label="搜索文档"
              placeholder="搜索标题与正文（支持中文）…"
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
            />
          </div>
          <Button type="submit" variant="outline">
            <MagnifyingGlassIcon size={14} weight="bold" aria-hidden="true" />
            搜索
          </Button>
        </form>
      ) : null}

      <Tabs
        className="mt-3 gap-3.5"
        value={selectedTab}
        onValueChange={(value) => {
          const nextTab = (value as CategoryTab) ?? 'all';
          setSelectedTab(nextTab);
          if (pagination) navigate({ category: nextTab });
          setVisibleCount(pageSize);
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <TabsList aria-label="文档分类">
            <TabsTab value="all">
              全部文件
              {!pagination ? (
                <Badge
                  className="ml-0.5 tabular-nums"
                  size="sm"
                  variant={selectedTab === 'all' ? 'default' : 'secondary'}
                >
                  {tabCounts.all}
                </Badge>
              ) : null}
            </TabsTab>
            <TabsTab value="markdown">
              文档正文
              {!pagination ? (
                <Badge
                  className="ml-0.5 tabular-nums"
                  size="sm"
                  variant={selectedTab === 'markdown' ? 'default' : 'secondary'}
                >
                  {tabCounts.markdown}
                </Badge>
              ) : null}
            </TabsTab>
            <TabsTab value="outputs">
              看板与产出物
              {!pagination ? (
                <Badge
                  className="ml-0.5 tabular-nums"
                  size="sm"
                  variant={selectedTab === 'outputs' ? 'default' : 'secondary'}
                >
                  {tabCounts.outputs}
                </Badge>
              ) : null}
            </TabsTab>
          </TabsList>

          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl aria-label="文档视图切换" role="group" size="default">
              <SegmentedControlItem
                aria-pressed={preferences.view === 'card'}
                data-checked={preferences.view === 'card' ? '' : undefined}
                onClick={() => updatePreferences({ ...preferences, view: 'card' })}
              >
                <SquaresFourIcon size={14} weight="bold" aria-hidden="true" />
                卡片
              </SegmentedControlItem>
              <SegmentedControlItem
                aria-pressed={preferences.view === 'list'}
                data-checked={preferences.view === 'list' ? '' : undefined}
                onClick={() => updatePreferences({ ...preferences, view: 'list' })}
              >
                <ListBulletsIcon size={14} weight="bold" aria-hidden="true" />
                列表
              </SegmentedControlItem>
            </SegmentedControl>

            <Select
              items={projectSelectItems}
              value={selectedProject}
              onValueChange={(value) => {
                const nextProject = value ?? 'all';
                setSelectedProject(nextProject);
                if (pagination) navigate({ project: nextProject });
                setVisibleCount(pageSize);
              }}
            >
              <SelectTrigger aria-label="项目筛选" className="w-auto min-w-[144px]">
                <SelectValue />
              </SelectTrigger>
              <SelectPopup align="end">
                {projectSelectItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>

            <Select
              items={activityItems}
              value={preferences.activity}
              onValueChange={(value) => {
                if (isActivityFilter(value)) {
                  updatePreferences({ ...preferences, activity: value });
                }
              }}
            >
              <SelectTrigger aria-label="活跃度筛选" className="w-auto min-w-[132px]">
                <SelectValue />
              </SelectTrigger>
              <SelectPopup align="end">
                {activityItems.map((item) => (
                  <SelectItem key={item.value} value={item.value}>
                    {item.label}
                  </SelectItem>
                ))}
              </SelectPopup>
            </Select>
          </div>
        </div>

        <TabsPanel value={selectedTab}>
          {renderedDocuments.length > 0 ? (
            preferences.view === 'card' ? (
              <div className={styles.cardGrid}>
                {renderedDocuments.map((document, index) => (
                  <DocumentCardEntry document={document} index={index} key={document.id} />
                ))}
              </div>
            ) : (
              <div className="hub-project-grid hub-project-grid-list !mt-0">
                {renderedDocuments.map((document) => (
                  <DocumentListEntry document={document} key={document.id} />
                ))}
              </div>
            )
          ) : (
            <Empty className="rounded-2xl border border-dashed py-12">
              <EmptyHeader>
                <EmptyMedia variant="icon">
                  <FilesIcon size={18} weight="bold" />
                </EmptyMedia>
                <EmptyTitle className="text-base">暂无匹配文件</EmptyTitle>
                <EmptyDescription>
                  {preferences.activity === '7d'
                    ? '近 7 天没有符合筛选条件的文件。'
                    : preferences.activity === '30d'
                      ? '近 30 天没有符合筛选条件的文件。'
                      : '暂无符合条件的文件。'}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          )}

          {pagination ? (
            <nav aria-label="文档分页" className={styles.loadMoreBar}>
              <Button
                disabled={pagination.page <= 1}
                size="sm"
                variant="outline"
                onClick={() => navigate({ page: String(pagination.page - 1) })}
              >
                上一页
              </Button>
              <span className={styles.loadMoreStatus}>
                第 {pagination.page} /{' '}
                {Math.max(1, Math.ceil(pagination.total / pagination.pageSize))} 页 · 共{' '}
                {pagination.total} 个文件
              </span>
              <Button
                disabled={pagination.page * pagination.pageSize >= pagination.total}
                size="sm"
                variant="outline"
                onClick={() => navigate({ page: String(pagination.page + 1) })}
              >
                下一页
              </Button>
            </nav>
          ) : null}

          {!pagination && hasMore ? (
            <div className={styles.loadMoreBar} ref={loadMoreRef}>
              <span className={styles.loadMoreStatus}>
                已显示 {renderedDocuments.length} / {visibleDocuments.length} 个文件
              </span>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  setVisibleCount((current) =>
                    Math.min(current + pageSize, visibleDocuments.length),
                  )
                }
              >
                加载更多
              </Button>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setVisibleCount(visibleDocuments.length)}
              >
                展开全部
              </Button>
            </div>
          ) : null}
        </TabsPanel>
      </Tabs>
    </section>
  );
}

function DocumentCardEntry({ document, index }: { document: DirectoryDocument; index: number }) {
  const Icon = getFormatIcon(document.format);
  const updatedLabel = formatChineseDate(document.updatedAt);
  const createdLabel = formatChineseDate(document.createdAt);

  return (
    <Card
      render={<Link href={document.href} />}
      className={`group flex min-h-[184px] flex-col justify-between gap-2.5 rounded-xl p-4 transition-[transform,border-color,box-shadow] duration-150 hover:-translate-y-0.5 hover:border-foreground/18 hover:shadow-md/5 ${
        document.fixed ? 'border-foreground/20' : ''
      }`}
    >
      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between gap-1.5">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <Badge className="font-mono text-[11px] tabular-nums" size="sm" variant="secondary">
              {String(index + 1).padStart(2, '0')}
            </Badge>
            <Badge className="gap-1 text-[11px] text-muted-foreground" size="sm" variant="outline">
              <Icon size={11} weight="bold" aria-hidden="true" />
              {formatShortLabel(document.format)}
            </Badge>
          </span>
          {document.fixed ? (
            <Badge size="sm" variant="default">
              置顶
            </Badge>
          ) : null}
        </div>

        <strong className="line-clamp-2 font-semibold text-[15px] text-foreground leading-[1.38]">
          {document.title}
        </strong>

        <p className="m-0 line-clamp-2 text-[12.5px] text-muted-foreground leading-[1.48]">
          {document.summary ?? document.type}
        </p>
      </div>

      <div className="mt-auto flex flex-col gap-1.5 border-border/60 border-t pt-2.5">
        <div className={styles.projectRow}>
          <ProjectBadgeIcon document={document} compact />
          <span className={styles.projectName}>
            {document.project}
            {document.type ? ` · ${document.type}` : ''}
          </span>
        </div>
        <small className="text-[11.5px] text-muted-foreground tabular-nums">
          {updatedLabel === createdLabel
            ? `更新于 ${updatedLabel}`
            : `更新于 ${updatedLabel} · 创建于 ${createdLabel}`}
        </small>
      </div>
    </Card>
  );
}

function DocumentListEntry({ document }: { document: DirectoryDocument }) {
  const Icon = getFormatIcon(document.format);
  const updatedLabel = formatChineseDate(document.updatedAt);
  const createdLabel = formatChineseDate(document.createdAt);

  return (
    <article className={`hub-project-card hub-project-card-list ${styles.listRow}`}>
      <div className="hub-project-card-body">
        <Link className={styles.listMain} href={document.href}>
          <span className={styles.listSymbol} aria-hidden="true">
            <ProjectBadgeIcon document={document} />
          </span>

          <div className={styles.listTitleBlock}>
            <div className={styles.listTitleRow}>
              <h3>{document.title}</h3>
              {document.fixed ? (
                <Badge size="sm" variant="default">
                  置顶
                </Badge>
              ) : null}
            </div>
            <div className={styles.listSubmeta}>
              <span>{document.project}</span>
              <span>·</span>
              <Badge
                className="gap-1 text-[10.5px] text-muted-foreground"
                size="sm"
                variant="outline"
              >
                <Icon size={10} weight="bold" aria-hidden="true" />
                {document.format.toUpperCase()}
              </Badge>
              <span>·</span>
              <span>{document.type}</span>
            </div>
          </div>

          <p className={styles.listSummary}>
            {document.summary ?? `${document.project} · ${document.type}`}
          </p>

          <div className={styles.listDates}>
            <span>更新 {updatedLabel}</span>
            {createdLabel !== updatedLabel ? <small>创建 {createdLabel}</small> : null}
          </div>
        </Link>
      </div>

      <div className="hub-project-actions">
        <Button render={<Link href={document.href} />} size="xs" variant="outline">
          打开
        </Button>
        {document.projectHref ? (
          <Button render={<Link href={document.projectHref} />} size="xs" variant="ghost">
            项目
          </Button>
        ) : null}
      </div>
    </article>
  );
}

function ProjectBadgeIcon({
  document,
  compact = false,
}: {
  document: DirectoryDocument;
  compact?: boolean;
}) {
  if (document.projectLogo) {
    return (
      <span className={compact ? styles.projectIconWrap : undefined} aria-hidden="true">
        <img
          className={compact ? styles.projectLogo : styles.listLogo}
          src={document.projectLogo}
          alt=""
        />
      </span>
    );
  }
  if (document.projectEmoji) {
    return (
      <span className={compact ? styles.projectIconWrap : styles.listEmoji} aria-hidden="true">
        {document.projectEmoji}
      </span>
    );
  }
  return (
    <span
      className={`hub-dot hub-dot-${document.projectAccent} ${compact ? styles.projectDot : ''}`}
      aria-hidden="true"
    />
  );
}

function getFormatIcon(format: string) {
  if (format === 'markdown') return FileMdIcon;
  if (format === 'pdf') return FilePdfIcon;
  if (format === 'html') return FileHtmlIcon;
  if (format === 'csv') return FileCsvIcon;
  return FileIcon;
}
