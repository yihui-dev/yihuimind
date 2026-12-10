import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import documentsData from '@/data/documents.json';
import skillsData from '@/data/skills.json';

export const supportedFileFormats = [
  'markdown',
  'html',
  'pdf',
  'csv',
  'json',
  'text',
  'image',
  'audio',
  'video',
  'excalidraw',
] as const;

export type FileFormat = (typeof supportedFileFormats)[number];
export type FileRenderMode = 'document' | 'sandbox' | 'pdf' | 'table' | 'code' | 'media';

export type LibraryDocument = {
  id: string;
  title: string;
  project: string;
  type: string;
  href: string;
  sourcePath: string;
  createdAt: string;
  updatedAt: string;
  summary?: string;
  tags?: string[];
  format?: FileFormat;
  renderMode?: FileRenderMode;
  /** 大素材已迁移到 R2 时的远程地址；设置后本地不再保留源文件，读取请求直接重定向过去。 */
  remoteUrl?: string;
  /** 设为 true 或数字序号（1, 2, ...）时，固定置顶在首页「近期文档」与文档库最前。 */
  fixed?: boolean | number;
};

export function isFixedDocument(doc: { fixed?: boolean | number }): boolean {
  if (typeof doc.fixed === 'number') return Number.isFinite(doc.fixed) && doc.fixed > 0;
  return Boolean(doc.fixed);
}

export function compareDocumentsByUpdate(
  left: { createdAt: string; updatedAt: string },
  right: { createdAt: string; updatedAt: string },
): number {
  const updatedDiff = new Date(right.updatedAt).getTime() - new Date(left.updatedAt).getTime();

  if (updatedDiff !== 0) return updatedDiff;
  return new Date(right.createdAt).getTime() - new Date(left.createdAt).getTime();
}

export function compareRecentDocuments<
  T extends { createdAt: string; updatedAt: string; fixed?: boolean | number },
>(left: T, right: T): number {
  const leftFixed = isFixedDocument(left);
  const rightFixed = isFixedDocument(right);

  if (leftFixed !== rightFixed) return leftFixed ? -1 : 1;

  if (leftFixed && rightFixed) {
    const leftOrder = typeof left.fixed === 'number' ? left.fixed : Number.POSITIVE_INFINITY;
    const rightOrder = typeof right.fixed === 'number' ? right.fixed : Number.POSITIVE_INFINITY;
    if (leftOrder !== rightOrder) return leftOrder - rightOrder;
  }

  return compareDocumentsByUpdate(left, right);
}

export type PersonalSkill = {
  id: string;
  name: string;
  category: string;
  summary: string;
  path: string;
};

export type WorkspaceSearchItem = {
  id: string;
  title: string;
  description: string;
  meta: string;
  href: string;
  kind: 'document' | 'skill';
  keywords: string;
};

export const libraryDocuments = documentsData as LibraryDocument[];
export const personalSkills = skillsData.skills as PersonalSkill[];

const formatByExtension: Record<string, FileFormat> = {
  '.md': 'markdown',
  '.mdx': 'markdown',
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
  '.gif': 'image',
  '.svg': 'image',
  '.mp3': 'audio',
  '.wav': 'audio',
  '.m4a': 'audio',
  '.mp4': 'video',
  '.webm': 'video',
  '.mov': 'video',
};

export function getDocumentFormat(document: LibraryDocument): FileFormat {
  return (
    document.format ?? formatByExtension[path.extname(document.sourcePath).toLowerCase()] ?? 'text'
  );
}

export function getDocumentRenderMode(document: LibraryDocument): FileRenderMode {
  if (document.renderMode) return document.renderMode;
  const format = getDocumentFormat(document);
  if (format === 'html') return 'sandbox';
  if (format === 'pdf') return 'pdf';
  if (format === 'csv') return 'table';
  if (['image', 'audio', 'video'].includes(format)) return 'media';
  if (['json', 'text'].includes(format)) return 'code';
  return 'document';
}

let cachedDocsMtime = -1;
let cachedDocsList: LibraryDocument[] = libraryDocuments;
let cachedDocsById = new Map<string, LibraryDocument>(libraryDocuments.map((doc) => [doc.id, doc]));

export function getLiveLibraryDocuments(): LibraryDocument[] {
  try {
    const filePath = path.join(
      path.resolve(/* turbopackIgnore: true */ process.cwd()),
      'src/data/documents.json',
    );
    const stat = fsSync.statSync(filePath);
    if (stat.mtimeMs !== cachedDocsMtime) {
      const parsed = JSON.parse(fsSync.readFileSync(filePath, 'utf8')) as LibraryDocument[];
      if (Array.isArray(parsed)) {
        cachedDocsMtime = stat.mtimeMs;
        cachedDocsList = parsed;
        cachedDocsById = new Map(parsed.map((doc) => [doc.id, doc]));
      }
    }
  } catch {
    // Fallback to build-time snapshot when running in edge/serverless without workspace disk.
  }
  return cachedDocsList;
}

let cachedSkillsMtime = -1;
let cachedSkillsBundle: { updatedAt: string; canonicalPath: string; skills: PersonalSkill[] } = {
  updatedAt: skillsData.source.updatedAt,
  canonicalPath: skillsData.source.canonicalPath,
  skills: personalSkills,
};

export function getLiveSkillsBundle() {
  try {
    const filePath = path.join(
      path.resolve(/* turbopackIgnore: true */ process.cwd()),
      'src/data/skills.json',
    );
    const stat = fsSync.statSync(filePath);
    if (stat.mtimeMs !== cachedSkillsMtime) {
      const parsed = JSON.parse(fsSync.readFileSync(filePath, 'utf8')) as typeof skillsData;
      if (parsed && Array.isArray(parsed.skills)) {
        cachedSkillsMtime = stat.mtimeMs;
        cachedSkillsBundle = {
          updatedAt: parsed.source?.updatedAt ?? skillsData.source.updatedAt,
          canonicalPath: parsed.source?.canonicalPath ?? skillsData.source.canonicalPath,
          skills: parsed.skills as PersonalSkill[],
        };
      }
    }
  } catch {
    // Fallback to build-time snapshot.
  }
  return cachedSkillsBundle;
}

export function getLibraryDocument(id: string) {
  getLiveLibraryDocuments();
  return cachedDocsById.get(id);
}

export function getPersonalSkill(id: string) {
  return getLiveSkillsBundle().skills.find((skill) => skill.id === id);
}

export function resolveWorkspacePath(sourcePath: string) {
  const workspaceRoot = path.resolve(/* turbopackIgnore: true */ process.cwd());
  const resolved = path.resolve(workspaceRoot, sourcePath);
  if (resolved !== workspaceRoot && !resolved.startsWith(`${workspaceRoot}${path.sep}`)) {
    throw new Error(`Source path is outside the workspace: ${sourcePath}`);
  }
  return resolved;
}

export async function readLibraryDocument(document: LibraryDocument) {
  return fs.readFile(resolveWorkspacePath(document.sourcePath));
}

export async function readPersonalSkill(skill: PersonalSkill) {
  const workspaceRoot = path.resolve(/* turbopackIgnore: true */ process.cwd());
  const bundle = getLiveSkillsBundle();
  const canonicalRoot = path.isAbsolute(bundle.canonicalPath)
    ? path.resolve(bundle.canonicalPath)
    : path.resolve(workspaceRoot, bundle.canonicalPath);
  const resolved = path.isAbsolute(skill.path)
    ? path.resolve(skill.path)
    : path.resolve(workspaceRoot, skill.path);
  if (!resolved.startsWith(`${canonicalRoot}${path.sep}`)) {
    throw new Error(`Skill path is outside the configured Skill directory: ${skill.path}`);
  }
  return fs.readFile(resolved, 'utf8');
}

export function getFileMimeType(document: LibraryDocument) {
  const extension = path.extname(document.sourcePath).toLowerCase();
  const byExtension: Record<string, string> = {
    '.md': 'text/markdown; charset=utf-8',
    '.mdx': 'text/markdown; charset=utf-8',
    '.html': 'text/html; charset=utf-8',
    '.htm': 'text/html; charset=utf-8',
    '.pdf': 'application/pdf',
    '.csv': 'text/csv; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.txt': 'text/plain; charset=utf-8',
    '.excalidraw': 'application/vnd.excalidraw+json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.webp': 'image/webp',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
  };
  return byExtension[extension] ?? 'application/octet-stream';
}

export const workspaceSearchItems: WorkspaceSearchItem[] = [
  ...libraryDocuments.map((document) => ({
    id: `document:${document.id}`,
    title: document.title,
    description: document.summary ?? `${document.project}中的${document.type}`,
    meta: `${document.project} / ${getDocumentFormat(document).toUpperCase()}`,
    href: document.href,
    kind: 'document' as const,
    keywords: [document.project, document.type, ...(document.tags ?? [])].join(' '),
  })),
  ...personalSkills.map((skill) => ({
    id: `skill:${skill.id}`,
    title: skill.name,
    description: skill.summary,
    meta: `Skill / ${skill.category}`,
    href: `/skills/${skill.id}`,
    kind: 'skill' as const,
    keywords: `${skill.category} ${skill.path}`,
  })),
];
