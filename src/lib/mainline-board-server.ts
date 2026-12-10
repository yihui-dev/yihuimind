import fs from 'node:fs/promises';
import path from 'node:path';

const DAILY_PLANNING_ROOT = path.join(process.cwd(), 'content/docs/daily-planning');

async function findWeeklyPlanFile(
  dir: string,
  targetFileName: string,
  depth: number,
): Promise<string | null> {
  if (depth > 3) return null;
  let entries;
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return null;
  }

  for (const entry of entries) {
    if (entry.isFile() && entry.name === targetFileName) {
      return path.join(dir, entry.name);
    }
  }

  if (depth === 3) return null;
  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const found = await findWeeklyPlanFile(path.join(dir, entry.name), targetFileName, depth + 1);
    if (found) return found;
  }

  return null;
}

export async function resolveWeeklyPlanHref(mondayStr: string): Promise<string> {
  const targetFileName = `${mondayStr}-weekly-plan.md`;
  const match = await findWeeklyPlanFile(DAILY_PLANNING_ROOT, targetFileName, 0);
  if (!match) return '/docs/daily-planning';

  const rel = path
    .relative(DAILY_PLANNING_ROOT, match)
    .split(path.sep)
    .join('/')
    .replace(/\.md$/i, '');
  return `/docs/daily-planning/${rel}`;
}
