'use client';

import {
  ArchiveIcon,
  ArrowCounterClockwiseIcon,
  FileTextIcon,
  FolderIcon,
  TrashIcon,
} from '@phosphor-icons/react';
import { Table } from 'antd';
import type { TableColumnsType } from 'antd';
import Link from 'next/link';
import { useState } from 'react';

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
import { Tabs, TabsList, TabsPanel, TabsTab } from '@/components/ui/tabs';
import { useArchivedProjectIds } from '@/hooks/use-archived-project-ids';
import { useDeletedProjectIds } from '@/hooks/use-deleted-project-ids';
import { useTrashActions } from '@/hooks/use-trash-actions';
import { formatChineseDate, formatChineseDateTime } from '@/lib/date-format';
import { describeFolderPath, type TrashItem } from '@/lib/trash';

export type TrashProject = {
  id: string;
  title: string;
  description: string;
  updatedAt: string;
  accent: 'pink' | 'green' | 'blue' | 'yellow';
  emoji?: string;
  logo?: string;
  href: string;
  archived?: boolean;
  deleted?: boolean;
};

type TrashTab = 'projects' | 'files' | 'archived';

/**
 * 回收站：项目和「文档与文件夹」共用一个页面，用 tab 切换。
 *
 * 项目的删除状态（只有归档项目能删）和文档、文件夹的删除 / 归档状态都存在 Postgres，
 * 还原时优先回原路径，原文件夹没了就落到项目根目录。
 * 删除和归档是两个互不干扰的桶，各占一个 tab。
 */
export function TrashDirectory({
  projects,
  items,
  archivedItems,
}: {
  projects: TrashProject[];
  items: TrashItem[];
  archivedItems: TrashItem[];
}) {
  const { archivedIds, setProjectArchived, error: archiveError } = useArchivedProjectIds(projects);
  const { deletedIds, setProjectDeleted, error: deleteError } = useDeletedProjectIds(projects);
  const [selectedTab, setSelectedTab] = useState<TrashTab>('projects');
  const deletedIdSet = new Set(deletedIds);
  const deletedProjects = projects.filter((project) => deletedIdSet.has(project.id));

  // 恢复 = 移出已删除列表 + 确保回到归档项目（删除只允许发生在归档项目上）。
  async function restoreProject(projectId: string) {
    if (!archivedIds.includes(projectId)) {
      if (!(await setProjectArchived(projectId, true))) return;
    }
    await setProjectDeleted(projectId, false);
  }

  return (
    <section className="hub-section hub-section-first" aria-label="回收站内容">
      {archiveError || deleteError ? (
        <p
          className="mb-3 rounded-lg border border-destructive/25 bg-destructive/8 px-3 py-2 text-destructive-foreground text-xs"
          role="alert"
        >
          {archiveError || deleteError}
        </p>
      ) : null}

      <Tabs
        className="gap-4"
        value={selectedTab}
        onValueChange={(value) => setSelectedTab((value as TrashTab) ?? 'projects')}
      >
        <TabsList aria-label="回收站分类">
          <TabsTab value="projects">
            项目
            <Badge
              className="ml-0.5 tabular-nums"
              size="sm"
              variant={selectedTab === 'projects' ? 'default' : 'secondary'}
            >
              {deletedProjects.length}
            </Badge>
          </TabsTab>
          <TabsTab value="files">
            文档与文件夹
            <Badge
              className="ml-0.5 tabular-nums"
              size="sm"
              variant={selectedTab === 'files' ? 'default' : 'secondary'}
            >
              {items.length}
            </Badge>
          </TabsTab>
          <TabsTab value="archived">
            已归档
            <Badge
              className="ml-0.5 tabular-nums"
              size="sm"
              variant={selectedTab === 'archived' ? 'default' : 'secondary'}
            >
              {archivedItems.length}
            </Badge>
          </TabsTab>
        </TabsList>

        <TabsPanel value="projects">
          <TrashProjectTable onRestore={restoreProject} projects={deletedProjects} />
        </TabsPanel>

        <TabsPanel value="files">
          <TrashFileTable items={items} />
        </TabsPanel>

        <TabsPanel value="archived">
          <TrashFileTable
            emptyHint="暂无已归档的文档和文件夹。在项目文档侧边栏把鼠标移到条目上，点右侧的三个点选「归档」即可放进这里。"
            emptyTitle="暂无已归档内容"
            items={archivedItems}
            timeLabel="归档时间"
          />
        </TabsPanel>
      </Tabs>
    </section>
  );
}

function TrashProjectTable({
  projects,
  onRestore,
}: {
  projects: TrashProject[];
  onRestore: (projectId: string) => void;
}) {
  if (projects.length === 0) {
    return (
      <Empty className="rounded-2xl border border-dashed bg-card/60 py-12">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <TrashIcon size={18} weight="bold" aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle className="text-base">暂无已删除的项目</EmptyTitle>
          <EmptyDescription>只有归档项目才能删除，恢复的项目会回到“归档项目”。</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const columns: TableColumnsType<TrashProject> = [
    {
      title: '项目',
      dataIndex: 'title',
      render: (_, project) => (
        <Link className="trash-project" href={project.href} title={project.title}>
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
          <span>{project.title}</span>
        </Link>
      ),
    },
    {
      title: '描述',
      dataIndex: 'description',
      className: 'trash-desc',
    },
    {
      title: '更新时间',
      dataIndex: 'updatedAt',
      className: 'trash-updated',
      sorter: (a, b) => a.updatedAt.localeCompare(b.updatedAt),
      render: (value: string) => <time dateTime={value}>{formatChineseDate(value)}</time>,
    },
    {
      title: '操作',
      key: 'actions',
      render: (_, project) => (
        <Button onClick={() => onRestore(project.id)} size="xs" type="button" variant="outline">
          <ArchiveIcon size={13} weight="bold" aria-hidden="true" />
          恢复到归档
        </Button>
      ),
    },
  ];

  return (
    <div className="trash-table-wrap">
      <Table<TrashProject>
        columns={columns}
        dataSource={projects}
        pagination={projects.length > 30 ? { pageSize: 30, showSizeChanger: false } : false}
        rowKey="id"
        scroll={{ x: 650 }}
        size="small"
      />
    </div>
  );
}

function TrashFileTable({
  items,
  timeLabel = '删除时间',
  emptyTitle = '暂无已删除的文档或文件夹',
  emptyHint = '暂无已删除的文档和文件夹。在项目文档侧边栏把鼠标移到条目上，点右侧的三个点选「删除」即可放进这里。',
}: {
  items: TrashItem[];
  timeLabel?: string;
  emptyTitle?: string;
  emptyHint?: string;
}) {
  const { restoreFromTrash, purgeFromTrash, isPending, status } = useTrashActions();
  const [pendingPurgeItem, setPendingPurgeItem] = useState<TrashItem | null>(null);

  async function restore(item: TrashItem) {
    const failure = await restoreFromTrash(item.id, item.version ?? -1);
    if (failure) window.alert(failure);
  }

  async function confirmPurge() {
    if (!pendingPurgeItem) return;
    const target = pendingPurgeItem;
    setPendingPurgeItem(null);
    const failure = await purgeFromTrash(target.id, target.version ?? -1);
    if (failure) window.alert(failure);
  }

  if (items.length === 0) {
    return (
      <Empty className="rounded-2xl border border-dashed bg-card/60 py-12">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <ArchiveIcon size={18} weight="bold" aria-hidden="true" />
          </EmptyMedia>
          <EmptyTitle className="text-base">{emptyTitle}</EmptyTitle>
          <EmptyDescription>{emptyHint}</EmptyDescription>
        </EmptyHeader>
      </Empty>
    );
  }

  const columns: TableColumnsType<TrashItem> = [
    {
      title: '名称',
      dataIndex: 'title',
      render: (_, item) => (
        <span className="trash-project">
          {item.kind === 'folder' ? (
            <FolderIcon size={16} weight="fill" aria-hidden="true" />
          ) : (
            <FileTextIcon size={16} weight="duotone" aria-hidden="true" />
          )}
          {item.url ? (
            <Link className="trash-item-link" href={item.url} title={item.title}>
              {item.title}
            </Link>
          ) : (
            <span>{item.title}</span>
          )}
        </span>
      ),
    },
    {
      title: '类型',
      dataIndex: 'kind',
      filters: [
        { text: '文件夹', value: 'folder' },
        { text: '文档', value: 'document' },
      ],
      onFilter: (value, item) => item.kind === value,
      render: (value: string) => (
        <Badge size="sm" variant="secondary">
          {value === 'folder' ? '文件夹' : '文档'}
        </Badge>
      ),
    },
    {
      title: '原项目',
      dataIndex: 'projectTitle',
      render: (_, item) => <Link href={`/docs/${item.projectId}`}>{item.projectTitle}</Link>,
    },
    {
      title: '原文件夹路径',
      key: 'folder',
      render: (_, item) =>
        describeFolderPath(item.kind === 'folder' ? item.folderPath.slice(0, -1) : item.folderPath),
    },
    {
      title: timeLabel,
      dataIndex: 'deletedAt',
      sorter: (a, b) => a.deletedAt.localeCompare(b.deletedAt),
      render: (value: string) => <time dateTime={value}>{formatChineseDateTime(value)}</time>,
    },
    {
      title: '操作',
      key: 'actions',
      render: (_, item) => (
        <div className="trash-actions">
          <Button
            disabled={isPending}
            onClick={() => void restore(item)}
            size="xs"
            type="button"
            variant="outline"
          >
            <ArrowCounterClockwiseIcon size={13} weight="bold" aria-hidden="true" />
            还原
          </Button>
          <Button
            disabled={isPending}
            onClick={() => setPendingPurgeItem(item)}
            size="xs"
            type="button"
            variant="destructive-outline"
          >
            彻底删除
          </Button>
        </div>
      ),
    },
  ];

  return (
    <div className="trash-table-wrap">
      {status ? (
        <p className="mb-2 text-muted-foreground text-xs" role="status">
          {status}
        </p>
      ) : null}
      <Table<TrashItem>
        columns={columns}
        dataSource={items}
        pagination={items.length > 30 ? { pageSize: 30, showSizeChanger: false } : false}
        rowKey="id"
        scroll={{ x: 850 }}
        size="small"
      />

      <AlertDialog
        open={Boolean(pendingPurgeItem)}
        onOpenChange={(open) => {
          if (!open) setPendingPurgeItem(null);
        }}
      >
        <AlertDialogPopup>
          <AlertDialogHeader>
            <AlertDialogTitle>
              彻底删除
              {pendingPurgeItem?.kind === 'folder' ? '文件夹' : '文档'}“{pendingPurgeItem?.title}”？
            </AlertDialogTitle>
            <AlertDialogDescription>
              它会永久从项目目录里消失且无法还原（磁盘上的原文件不会被删除）。之后再还原原本放在这里的文档，会落到「
              {pendingPurgeItem?.projectTitle}」的根目录。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogClose render={<Button size="sm" variant="outline" />}>
              取消
            </AlertDialogClose>
            <Button
              disabled={isPending}
              onClick={() => void confirmPurge()}
              size="sm"
              type="button"
              variant="destructive"
            >
              确认彻底删除
            </Button>
          </AlertDialogFooter>
        </AlertDialogPopup>
      </AlertDialog>
    </div>
  );
}
