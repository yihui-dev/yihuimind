import { ArrowLeftIcon } from '@phosphor-icons/react/dist/ssr';
import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import path from 'node:path';

import { FilePreview } from '@/components/file-preview';
import { WorkspaceShell } from '@/components/workspace-shell';
import {
  getDocumentFormat,
  getDocumentRenderMode,
  getLibraryDocument,
  libraryDocuments,
  readLibraryDocument,
  resolveWorkspacePath,
} from '@/lib/library';

type PageProps = { params: Promise<{ id: string }> };

export default async function FilePage({ params }: PageProps) {
  const { id } = await params;
  const document = getLibraryDocument(id);
  if (!document) notFound();
  // 外链登记（如托管在 R2 的大文件）没有本地 sourcePath，列表直接跳外链，这里不提供预览页。
  if (!document.sourcePath) notFound();

  const format = getDocumentFormat(document);
  const renderMode = getDocumentRenderMode(document);
  const textFormat = ['markdown', 'csv', 'json', 'text', 'excalidraw'].includes(format);
  let source: string | undefined;
  if (textFormat) {
    try {
      source = (await readLibraryDocument(document)).toString('utf8');
      if (format === 'markdown') {
        source = source.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
      }
    } catch {
      notFound();
    }
  }

  return (
    <WorkspaceShell
      active="docs"
      kicker={`${document.project} / ${format.toUpperCase()}`}
      title={document.title}
      action={
        <Link className="hub-primary-action" href="/docs">
          <ArrowLeftIcon size={16} weight="bold" />
          返回文档库
        </Link>
      }
    >
      <section className="hub-section file-detail-section">
        <FilePreview
          id={document.id}
          title={document.title}
          format={format}
          renderMode={renderMode}
          source={source}
          absolutePath={resolveWorkspacePath(document.sourcePath)}
          relativePath={document.sourcePath}
          fileName={path.basename(document.sourcePath)}
          documentType={document.type}
          updatedAt={document.updatedAt}
        />
      </section>
    </WorkspaceShell>
  );
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const document = getLibraryDocument((await params).id);
  return document ? { title: document.title, description: document.summary } : {};
}

export function generateStaticParams() {
  return libraryDocuments
    .filter((document) => document.sourcePath && getDocumentFormat(document) !== 'markdown')
    .map((document) => ({ id: document.id }));
}
