import { RuntimeRefresh } from '@/components/runtime-refresh';
import { TrashDirectory, type TrashProject } from '@/components/trash-directory';
import { WorkspaceShell } from '@/components/workspace-shell';
import { pick } from '@/lib/i18n';
import { getRequestLocale } from '@/lib/i18n-server';
import { service } from '@/lib/platform/service';
import { serverActor } from '@/lib/platform/http';
import { sortTrashItems } from '@/lib/trash';
import { readTrashRecord } from '@/lib/trash-store';

export async function generateMetadata() {
  const locale = await getRequestLocale();
  return { title: pick(locale, '回收站', 'Trash') };
}

export const dynamic = 'force-dynamic';

export default async function TrashPage() {
  const [locale, record, result] = await Promise.all([
    getRequestLocale(),
    readTrashRecord(),
    service('list_projects', { includeDeleted: true, pageSize: 200 }, await serverActor()),
  ]);
  const projects = result.items as TrashProject[];
  const items = sortTrashItems(record.items.filter((item) => item.status === 'trashed'));
  const archivedItems = sortTrashItems(record.items.filter((item) => item.status === 'archived'));

  return (
    <WorkspaceShell active="trash" title={pick(locale, '回收站', 'Trash')}>
      <RuntimeRefresh />
      <TrashDirectory archivedItems={archivedItems} items={items} projects={projects} />
    </WorkspaceShell>
  );
}
