import { DocsPageProvider } from '@/components/docs-page-context';
import { DocsTocSlot } from '@/components/docs-toc-slot';
import { FilePreview } from '@/components/file-preview';
import { KanbanBoard } from '@/components/kanban-board';
import { MarkdownDocument } from '@/components/markdown-document';
import { mdxComponents } from '@/components/mdx-components';
import { docsProjects, getDocsProject } from '@/lib/docs-projects';
import { getKanbanBoard } from '@/lib/kanban';
import {
  getDocumentFormat,
  getDocumentRenderMode,
  getLibraryDocument,
  libraryDocuments,
  readLibraryDocument,
  resolveWorkspacePath,
} from '@/lib/library';
import { source } from '@/lib/source';
import { TOCPopover, TOCProvider } from 'fumadocs-ui/layouts/docs/page/slots/toc';
import { DocsBody, DocsDescription, DocsPage, DocsTitle } from 'fumadocs-ui/page';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import fs from 'node:fs/promises';
import path from 'node:path';

type PageProps = {
  params: Promise<{
    slug?: string[];
  }>;
};

const docsPageSlots = {
  toc: { provider: TOCProvider, main: DocsTocSlot, popover: TOCPopover },
};

const workspaceRoot = path.resolve(process.cwd());

export default async function Page({ params }: PageProps) {
  const { slug } = await params;
  const scopedFile = getScopedFile(slug);

  if (scopedFile) {
    const format = getDocumentFormat(scopedFile);
    const renderMode = getDocumentRenderMode(scopedFile);
    const textFormat = ['markdown', 'csv', 'json', 'text', 'excalidraw'].includes(format);
    let fileSource: string | undefined;

    if (textFormat) {
      try {
        fileSource = (await readLibraryDocument(scopedFile)).toString('utf8');
        if (format === 'markdown') {
          fileSource = fileSource.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
        }
      } catch {
        notFound();
      }
    }

    return (
      <DocsPageProvider
        value={{
          filePath: scopedFile.sourcePath,
          fileTitle: scopedFile.title,
          projectId: slug?.[0],
          workspaceRoot,
        }}
      >
        <DocsPage
          toc={[]}
          full
          className="mx-0 max-w-none"
          slots={docsPageSlots}
          tableOfContent={{ enabled: true }}
        >
          <DocsTitle>{scopedFile.title}</DocsTitle>
          <DocsDescription>{scopedFile.summary}</DocsDescription>
          <DocsBody>
            <div className="not-prose">
              <FilePreview
                id={scopedFile.id}
                title={scopedFile.title}
                format={format}
                renderMode={renderMode}
                source={fileSource}
                absolutePath={resolveWorkspacePath(scopedFile.sourcePath)}
                relativePath={scopedFile.sourcePath}
                fileName={path.basename(scopedFile.sourcePath)}
                documentType={scopedFile.type}
                updatedAt={scopedFile.updatedAt}
              />
            </div>
          </DocsBody>
        </DocsPage>
      </DocsPageProvider>
    );
  }

  const page = source.getPage(slug);

  if (!page) {
    const liveMd = await readLiveMarkdownFallback(slug);
    if (!liveMd) notFound();
    return (
      <DocsPageProvider
        value={{
          filePath: liveMd.relativePath,
          fileTitle: liveMd.title,
          projectId: slug?.[0],
          workspaceRoot,
        }}
      >
        <DocsPage
          toc={[]}
          className="mx-0 max-w-none"
          slots={docsPageSlots}
          tableOfContent={{ enabled: true }}
        >
          <DocsTitle>{liveMd.title}</DocsTitle>
          {liveMd.description ? <DocsDescription>{liveMd.description}</DocsDescription> : null}
          <DocsBody>
            <MarkdownDocument source={liveMd.body} />
          </DocsBody>
        </DocsPage>
      </DocsPageProvider>
    );
  }

  const { body: MDX, toc } = await page.data.load();
  const kanbanColumns = getKanbanBoard(slug);
  const filePath = page.absolutePath ? path.relative(workspaceRoot, page.absolutePath) : undefined;

  return (
    <DocsPageProvider
      value={{ filePath, fileTitle: page.data.title, projectId: slug?.[0], workspaceRoot }}
    >
      <DocsPage
        toc={toc}
        full={page.data.full}
        className="mx-0 max-w-none"
        slots={docsPageSlots}
        tableOfContent={{ enabled: true }}
      >
        <DocsTitle>{page.data.title}</DocsTitle>
        <DocsDescription>{page.data.description}</DocsDescription>
        <DocsBody>
          {kanbanColumns ? (
            <KanbanBoard columns={kanbanColumns} />
          ) : (
            <MDX components={mdxComponents} />
          )}
        </DocsBody>
      </DocsPage>
    </DocsPageProvider>
  );
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { slug } = await params;
  const scopedFile = getScopedFile(slug);

  if (scopedFile) {
    return {
      title: scopedFile.title,
      description: scopedFile.summary,
    };
  }

  const page = source.getPage(slug);

  if (!page) {
    const liveMd = await readLiveMarkdownFallback(slug);
    return liveMd ? { title: liveMd.title, description: liveMd.description } : {};
  }

  return {
    title: page.data.title,
    description: page.data.description,
  };
}

export function generateStaticParams() {
  const getSidebarUrls = (
    items: NonNullable<(typeof docsProjects)[number]['sidebarItems']>,
  ): string[] =>
    items.flatMap((item) =>
      item.children ? getSidebarUrls(item.children) : item.url ? [item.url] : [],
    );

  const scopedFiles = docsProjects.flatMap((project) =>
    getSidebarUrls(project.sidebarItems ?? []).flatMap((url) => {
      const match = url.match(/^\/docs\/([^/]+)\/files\/([^/]+)$/);
      return match ? [{ slug: [match[1], 'files', match[2]] }] : [];
    }),
  );

  const registeredFiles = libraryDocuments.flatMap((document) => {
    const match = document.href.match(/^\/docs\/([^/]+)\/files\/([^/]+)$/);
    return match && getScopedFile([match[1], 'files', match[2]])
      ? [{ slug: [match[1], 'files', match[2]] }]
      : [];
  });
  const params = [...source.generateParams('slug'), ...scopedFiles, ...registeredFiles];
  return params.filter(
    (item, index) =>
      Array.isArray(item.slug) &&
      item.slug.length > 0 &&
      params.findIndex((candidate) => candidate.slug?.join('/') === item.slug?.join('/')) === index,
  );
}

async function readLiveMarkdownFallback(slug?: string[]) {
  if (!slug || slug.length === 0) return undefined;
  const decoded = slug.map((seg) => {
    try {
      return decodeURIComponent(seg);
    } catch {
      return seg;
    }
  });
  if (
    decoded.some(
      (seg) => !seg || seg === '.' || seg === '..' || seg.includes('/') || seg.includes('\\'),
    )
  ) {
    return undefined;
  }
  const baseRel = path.posix.join('content/docs', ...decoded);
  const candidates = [
    `${baseRel}.md`,
    `${baseRel}.mdx`,
    `${baseRel}/index.md`,
    `${baseRel}/index.mdx`,
  ];
  for (const rel of candidates) {
    try {
      const abs = resolveWorkspacePath(rel);
      const raw = await fs.readFile(abs, 'utf8');
      const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?/);
      let title = decoded[decoded.length - 1];
      let description: string | undefined;
      let body = raw;
      if (fmMatch) {
        body = raw.slice(fmMatch[0].length);
        const t = fmMatch[1]
          .match(/^title:\s*(.+)$/m)?.[1]
          ?.trim()
          .replace(/^['"]|['"]$/g, '');
        const d = fmMatch[1]
          .match(/^description:\s*(.+)$/m)?.[1]
          ?.trim()
          .replace(/^['"]|['"]$/g, '');
        if (t) title = t;
        if (d) description = d;
      } else {
        const h1 = raw.match(/^#\s+(.+)$/m);
        if (h1) title = h1[1].trim();
      }
      return { relativePath: rel, title, description, body };
    } catch {
      // try next candidate
    }
  }
  return undefined;
}

function getScopedFile(slug?: string[]) {
  if (slug?.length !== 3 || slug[1] !== 'files') return undefined;

  const project = getDocsProject(slug);
  const document = getLibraryDocument(slug[2]);
  if (!project || !document) return undefined;

  const scopedUrl = `/docs/${project.id}/files/${document.id}`;
  const containsUrl = (items: NonNullable<typeof project.sidebarItems>): boolean =>
    items.some((item) => item.url === scopedUrl || (item.children && containsUrl(item.children)));
  const registeredInProject =
    document.href === scopedUrl && document.sourcePath.startsWith(`content/docs/${project.id}/`);
  return (project.sidebarItems && containsUrl(project.sidebarItems)) ||
    (!project.sidebarItems && registeredInProject)
    ? document
    : undefined;
}
