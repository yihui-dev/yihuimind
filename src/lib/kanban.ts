import fs from 'node:fs';
import path from 'node:path';

export type KanbanCard = {
  text: string;
  checked: boolean;
};

export type KanbanColumn = {
  title: string;
  cards: KanbanCard[];
};

function isKanbanBoardSource(raw: string): boolean {
  const frontmatter = raw.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  if (!frontmatter) return false;
  return /^kanban-plugin:\s*board\s*$/m.test(frontmatter[1]);
}

function parseKanbanColumns(raw: string): KanbanColumn[] {
  const withoutFrontmatter = raw.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  const withoutSettings = withoutFrontmatter.replace(/%%\s*kanban:settings[\s\S]*?%%/g, '');
  const columns: KanbanColumn[] = [];
  let current: KanbanColumn | null = null;

  for (const line of withoutSettings.split(/\r?\n/)) {
    const heading = line.match(/^##\s+(.+?)\s*$/);
    if (heading) {
      current = { title: heading[1].trim(), cards: [] };
      columns.push(current);
      continue;
    }

    const card = line.match(/^[-*]\s+\[([ xX])\]\s*(.*)$/);
    if (card && current) {
      current.cards.push({ checked: card[1].toLowerCase() === 'x', text: card[2].trim() });
    }
  }

  return columns;
}

export function getKanbanBoard(slug?: string[]): KanbanColumn[] | undefined {
  if (!slug?.length) return undefined;

  const decodedSlug = slug.map((segment) => decodeURIComponent(segment));
  const base = path.join(process.cwd(), 'content/docs', ...decodedSlug);
  const candidate = [`${base}.md`, `${base}.mdx`].find((file) => fs.existsSync(file));
  if (!candidate) return undefined;

  const raw = fs.readFileSync(candidate, 'utf8');
  if (!isKanbanBoardSource(raw)) return undefined;

  return parseKanbanColumns(raw);
}
