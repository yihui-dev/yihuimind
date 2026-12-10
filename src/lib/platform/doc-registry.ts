import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export type RegisterDocumentInput = {
  root?: string;
  filePath: string;
  id?: string;
  title?: string;
  type?: string;
  summary?: string;
  tags?: string[];
  fixed?: boolean | number;
  updatedAt?: string;
  skipDb?: boolean;
};

export type RegisterDocumentResult = {
  id: string;
  title: string;
  project: string;
  projectId: string;
  href: string;
  sourcePath: string;
  updatedAt: string;
  sidebarUpdated: boolean;
  indexFilesUpdated: string[];
  dbIndexed: boolean;
};

function ensureEnvLoaded(root: string) {
  if (!process.env.DATABASE_URL && typeof process.loadEnvFile === 'function') {
    for (const name of ['.env.local', '.env']) {
      const full = path.join(root, name);
      if (fsSync.existsSync(full)) process.loadEnvFile(full);
    }
  }
}

import { getWorkspaceTimezone } from '../config';

function shanghaiToday(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: getWorkspaceTimezone(),
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

async function acquireLock(lockDir: string, timeoutMs = 15_000): Promise<() => Promise<void>> {
  const start = Date.now();
  while (true) {
    try {
      await fs.mkdir(lockDir);
      await fs.writeFile(
        path.join(lockDir, 'owner.json'),
        JSON.stringify({ pid: process.pid, at: Date.now() }),
      );
      return async () => {
        await fs.rm(lockDir, { recursive: true, force: true });
      };
    } catch (err: any) {
      if (err?.code !== 'EEXIST') throw err;
      try {
        const stat = await fs.stat(lockDir);
        if (Date.now() - stat.mtimeMs > 60_000) {
          await fs.rm(lockDir, { recursive: true, force: true });
          continue;
        }
      } catch {
        // ignore race
      }
      if (Date.now() - start > timeoutMs) {
        throw new Error(`Timed out waiting for registry lock: ${lockDir}`);
      }
      await new Promise((r) => setTimeout(r, 80));
    }
  }
}

async function atomicWriteText(targetPath: string, content: string) {
  const tmpPath = `${targetPath}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
  const handle = await fs.open(tmpPath, 'wx', 0o644);
  try {
    await handle.writeFile(content, 'utf8');
    await handle.sync();
  } finally {
    await handle.close();
  }
  await fs.rename(tmpPath, targetPath);
}

function decodeHtmlEntities(str: string): string {
  return str
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function extractFileMeta(
  raw: string,
  ext: string,
): { title?: string; summary?: string; lastModified?: string } {
  if (ext === '.md' || ext === '.mdx') {
    const fm = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
    let title: string | undefined;
    let summary: string | undefined;
    let lastModified: string | undefined;
    if (fm) {
      const getField = (key: string) => {
        const m = fm[1].match(new RegExp(`^${key}:\\s*(.+)$`, 'm'));
        return m ? m[1].trim().replace(/^['"]|['"]$/g, '') : undefined;
      };
      title = getField('title');
      summary = getField('description') ?? getField('summary');
      const lm = getField('lastModified') ?? getField('date');
      if (lm && /^\d{4}-\d{2}-\d{2}$/.test(lm)) lastModified = lm;
    }
    if (!title) {
      const h1 = raw.match(/^#\s+(.+)$/m);
      if (h1) title = h1[1].trim();
    }
    return { title, summary, lastModified };
  }
  if (ext === '.html' || ext === '.htm') {
    const titleMatch = raw.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const descMatch =
      raw.match(/<meta[^>]+name=["']description["'][^>]+content=["']([\s\S]*?)["'][^>]*>/i) ??
      raw.match(/<meta[^>]+content=["']([\s\S]*?)["'][^>]+name=["']description["'][^>]*>/i);
    const h1Match = raw.match(/<h1[^>]*>([\s\S]*?)<\/h1>/i);
    const stripTags = (s: string) => decodeHtmlEntities(s.replace(/<[^>]+>/g, ''));
    return {
      title: titleMatch ? stripTags(titleMatch[1]) : h1Match ? stripTags(h1Match[1]) : undefined,
      summary: descMatch ? decodeHtmlEntities(descMatch[1]) : undefined,
    };
  }
  return {};
}

function slugifyId(projectId: string, baseName: string): string {
  const ascii = baseName
    .normalize('NFKD')
    .replace(/[^\w-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .toLowerCase();
  if (ascii && /[a-z0-9]{3}/.test(ascii)) {
    return ascii.startsWith(projectId.toLowerCase()) ? ascii : `${projectId}-${ascii}`;
  }
  return `${projectId}-${Buffer.from(baseName).toString('hex').slice(0, 16)}`;
}

function inferFormat(ext: string): string {
  const map: Record<string, string> = {
    '.md': 'md',
    '.mdx': 'mdx',
    '.html': 'html',
    '.htm': 'html',
    '.pdf': 'pdf',
    '.csv': 'csv',
    '.json': 'json',
    '.txt': 'text',
    '.excalidraw': 'excalidraw',
    '.png': 'image',
    '.jpg': 'image',
    '.jpeg': 'image',
    '.webp': 'image',
    '.svg': 'image',
    '.mp3': 'audio',
    '.wav': 'audio',
    '.m4a': 'audio',
    '.mp4': 'video',
    '.webm': 'video',
    '.mov': 'video',
  };
  return map[ext] ?? 'text';
}

function sanitizeTableCell(text: string): string {
  return text.replace(/\|/g, '｜').replace(/\r?\n/g, ' ').trim();
}

async function upsertIndexMarkdown(
  indexPath: string,
  opts: {
    title: string;
    href: string;
    summary: string;
    updatedAt: string;
    docId: string;
    fileStem: string;
  },
): Promise<boolean> {
  if (!fsSync.existsSync(indexPath)) return false;
  const original = await fs.readFile(indexPath, 'utf8');
  let next = original.replace(/^(lastModified:\s*)\d{4}-\d{2}-\d{2}$/m, `$1${opts.updatedAt}`);
  const safeTitle = sanitizeTableCell(opts.title);
  const safeSummary = sanitizeTableCell(opts.summary || opts.title);
  const newRow = `| 📄 [${safeTitle}](${opts.href}) | ${safeSummary} | ${opts.updatedAt} |`;

  const lines = next.split('\n');
  const matchIdx = lines.findIndex(
    (line) =>
      line.trim().startsWith('|') &&
      (line.includes(`](${opts.href})`) ||
        line.includes(`/files/${opts.docId})`) ||
        (opts.fileStem.length >= 8 && line.includes(`/${opts.fileStem})`))),
  );

  if (matchIdx >= 0) {
    lines[matchIdx] = newRow;
    next = lines.join('\n');
  } else {
    const sepIdx = lines.findIndex((line) => /^\|\s*---/.test(line.trim()));
    if (sepIdx >= 0) {
      lines.splice(sepIdx + 1, 0, newRow);
      next = lines.join('\n');
    }
  }

  if (next !== original) {
    await atomicWriteText(indexPath, next);
    return true;
  }
  return false;
}

export async function registerWorkspaceDocument(
  input: RegisterDocumentInput,
): Promise<RegisterDocumentResult> {
  const root = path.resolve(input.root ?? process.cwd());
  const absFile = path.resolve(root, input.filePath);
  const relPath = path.relative(root, absFile).split(path.sep).join('/');

  if (!relPath.startsWith('content/docs/')) {
    throw new Error(`Document must live under content/docs/<project>/..., got: ${relPath}`);
  }
  if (!fsSync.existsSync(absFile)) {
    throw new Error(`Document file does not exist on disk: ${relPath}`);
  }

  const parts = relPath.split('/');
  const projectId = parts[2];
  const relInsideProject = parts.slice(3);
  if (!projectId || relInsideProject.length === 0) {
    throw new Error(`Document path must include a project folder under content/docs/: ${relPath}`);
  }

  const ext = path.extname(absFile).toLowerCase();
  const fileStem = path.basename(absFile, path.extname(absFile));
  const isMarkdown = ext === '.md' || ext === '.mdx';
  const textReadable = ['.md', '.mdx', '.html', '.htm'].includes(ext);
  const rawContent = textReadable ? await fs.readFile(absFile, 'utf8') : '';
  const extracted = textReadable ? extractFileMeta(rawContent, ext) : {};

  const lockDir = path.join(root, 'src/data/.documents-registry.lock');
  const release = await acquireLock(lockDir);

  let finalEntry: Record<string, any>;
  let projectTitle = projectId;
  let sidebarUpdated = false;
  const indexFilesUpdated: string[] = [];

  try {
    const docsJsonPath = path.join(root, 'src/data/documents.json');
    const projectsJsonPath = path.join(root, 'src/data/docs-projects.json');
    const documents: Record<string, any>[] = JSON.parse(await fs.readFile(docsJsonPath, 'utf8'));
    const docsProjects: Record<string, any>[] = JSON.parse(
      await fs.readFile(projectsJsonPath, 'utf8'),
    );

    const projectConfig = docsProjects.find((p) => p.id === projectId);
    if (projectConfig?.title) projectTitle = String(projectConfig.title);

    const existingIdx = documents.findIndex(
      (d) => d.sourcePath === relPath || (input.id && d.id === input.id),
    );
    const existing = existingIdx >= 0 ? documents[existingIdx] : undefined;

    const docId =
      input.id?.trim() ||
      existing?.id ||
      (/^[a-z0-9][a-z0-9._-]*$/i.test(fileStem) && fileStem.toLowerCase() !== 'index'
        ? fileStem
        : slugifyId(projectId, relInsideProject.join('-').replace(/\.[^.]+$/, '')));

    let href: string;
    if (isMarkdown) {
      const withoutExt = relInsideProject.join('/').replace(/\.mdx?$/i, '');
      if (withoutExt === 'index') {
        href = `/docs/${projectId}`;
      } else if (withoutExt.endsWith('/index')) {
        href = `/docs/${projectId}/${withoutExt.slice(0, -'/index'.length)}`;
      } else {
        href = `/docs/${projectId}/${withoutExt}`;
      }
    } else {
      href = `/docs/${projectId}/files/${docId}`;
    }

    const today = shanghaiToday();
    const updatedAt = input.updatedAt?.trim() || extracted.lastModified || today;
    const createdAt = existing?.createdAt || updatedAt;
    const title = input.title?.trim() || extracted.title || existing?.title || fileStem;
    const summary = input.summary?.trim() ?? extracted.summary ?? existing?.summary ?? '';
    const type =
      input.type?.trim() ||
      existing?.type ||
      (relInsideProject[0] === '营销内容'
        ? '营销内容'
        : relInsideProject[0] === '数据'
          ? '数据文档'
          : isMarkdown && fileStem === 'index'
            ? '目录索引'
            : '项目文档');
    const format = inferFormat(ext);
    const tags = input.tags?.length ? input.tags : (existing?.tags ?? [projectTitle]);

    finalEntry = {
      ...(existing ?? {}),
      id: docId,
      title,
      project: projectTitle,
      type,
      format,
      href,
      sourcePath: relPath,
      summary,
      tags,
      createdAt,
      updatedAt,
      ...(input.fixed !== undefined ? { fixed: input.fixed } : {}),
    };

    if (existingIdx >= 0) {
      documents[existingIdx] = finalEntry;
    } else {
      documents.push(finalEntry);
    }
    await atomicWriteText(docsJsonPath, `${JSON.stringify(documents, null, 2)}\n`);

    // Sync manual sidebarItems in docs-projects.json if configured
    const isIndexDoc = isMarkdown && fileStem === 'index';
    if (projectConfig && Array.isArray(projectConfig.sidebarItems) && !isIndexDoc) {
      const items: any[] = projectConfig.sidebarItems;
      const matchesCandidate = (url?: string) =>
        Boolean(
          url &&
            (url === href ||
              url === `/docs/${projectId}/files/${docId}` ||
              (fileStem.length >= 8 && url.endsWith(`/${fileStem}`))),
        );

      let foundAndUpdated = false;
      const updateTree = (nodes: any[]): boolean => {
        for (const node of nodes) {
          if (matchesCandidate(node.url)) {
            if (node.name !== title || node.url !== href) {
              node.name = title;
              node.url = href;
              sidebarUpdated = true;
            }
            foundAndUpdated = true;
            return true;
          }
          if (Array.isArray(node.children) && updateTree(node.children)) return true;
        }
        return false;
      };

      updateTree(items);

      if (!foundAndUpdated) {
        if (relInsideProject.length >= 2) {
          const folderName = relInsideProject[0];
          let folderNode = items.find((n) => Array.isArray(n.children) && n.name === folderName);
          if (!folderNode) {
            folderNode = { name: folderName, children: [] };
            items.unshift(folderNode);
          }
          folderNode.children.unshift({ name: title, url: href });
        } else {
          items.unshift({ name: title, url: href });
        }
        sidebarUpdated = true;
      }

      if (sidebarUpdated) {
        await atomicWriteText(projectsJsonPath, `${JSON.stringify(docsProjects, null, 2)}\n`);
      }
    }

    // Sync project & subfolder index.md tables
    if (!isIndexDoc) {
      const candidates = [path.join(root, 'content/docs', projectId, 'index.md')];
      if (relInsideProject.length >= 2) {
        candidates.push(
          path.join(root, 'content/docs', projectId, relInsideProject[0], 'index.md'),
        );
      }
      for (const indexCandidate of candidates) {
        const changed = await upsertIndexMarkdown(indexCandidate, {
          title,
          href,
          summary,
          updatedAt,
          docId,
          fileStem,
        });
        if (changed) {
          indexFilesUpdated.push(path.relative(root, indexCandidate).split(path.sep).join('/'));
        }
      }
    }
  } finally {
    await release();
  }

  let dbIndexed = false;
  if (!input.skipDb) {
    ensureEnvLoaded(root);
    const { resolveDbConfig } = await import('./config');
    const dbConfig = resolveDbConfig();
    let bridged = false;
    if (dbConfig.mode === 'local' && dbConfig.dataDir) {
      const { findActiveLocalBridge, invokeViaHttp } = await import('./local-bridge');
      const bridge = await findActiveLocalBridge(dbConfig.dataDir);
      if (bridge) {
        await invokeViaHttp(bridge, 'index_document', { docId: finalEntry!.id });
        dbIndexed = true;
        bridged = true;
      }
    }
    if (!bridged) {
      const { withTransaction, closeDb } = await import('../db');
      const { indexDocument } = await import('./seed');
      try {
        await withTransaction(async (q) => {
          await q('SELECT pg_advisory_xact_lock(73629419)');
          await indexDocument(q, root, finalEntry!);
        });
        dbIndexed = true;
      } finally {
        await closeDb();
      }
    }
  }

  return {
    id: finalEntry!.id,
    title: finalEntry!.title,
    project: projectTitle,
    projectId,
    href: finalEntry!.href,
    sourcePath: relPath,
    updatedAt: finalEntry!.updatedAt,
    sidebarUpdated,
    indexFilesUpdated,
    dbIndexed,
  };
}
