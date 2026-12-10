import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';

import { yihuimindConfig } from './config';
import { queryDb } from './db';

export type ProjectPulseItem = {
  key: string;
  label: string;
  date: string | null;
  visitors: number | null;
  deltaPct: number | null;
  signups: number | null;
};

export type P0PulseSummary = {
  latestDate: string | null;
  projects: ProjectPulseItem[];
};

let cachedAt = 0;
let cachedSig = '';
let cachedPulse: P0PulseSummary | null = null;

function computePulseFromMaps(
  key: string,
  label: string,
  visitorsByDate: Map<string, number>,
  signupsByDate: Map<string, number>,
): ProjectPulseItem {
  const oaDates = [...visitorsByDate.keys()].sort();
  const lastDate = oaDates[oaDates.length - 1];
  const prevDate = oaDates[oaDates.length - 2];
  const visitors = lastDate ? (visitorsByDate.get(lastDate) ?? null) : null;
  const prevVisitors = prevDate ? (visitorsByDate.get(prevDate) ?? null) : null;
  const deltaPct =
    visitors != null && prevVisitors != null && prevVisitors > 0
      ? Math.round(((visitors - prevVisitors) / prevVisitors) * 100)
      : null;
  const sDates = [...signupsByDate.keys()].sort();
  const signups =
    (lastDate ? signupsByDate.get(lastDate) : undefined) ??
    (sDates.length ? signupsByDate.get(sDates[sDates.length - 1]) : undefined) ??
    null;
  return {
    key,
    label,
    date: lastDate ?? sDates[sDates.length - 1] ?? null,
    visitors,
    deltaPct,
    signups,
  };
}

function statSig(p: string): string {
  try {
    const st = fsSync.statSync(p);
    return `${st.mtimeMs}:${st.size}`;
  } catch {
    return '0';
  }
}

async function readProductPulse(
  root: string,
  key: string,
  label: string,
): Promise<ProjectPulseItem> {
  const oaFile = path.join(root, `src/data/metrics/${key}/oa-daily.json`);
  const prodFile = path.join(root, `src/data/metrics/${key}/product-daily.json`);
  const [oa, prod] = await Promise.all([
    fs
      .readFile(oaFile, 'utf8')
      .then((s) => JSON.parse(s))
      .catch(() => ({ rows: [] })),
    fs
      .readFile(prodFile, 'utf8')
      .then((s) => JSON.parse(s))
      .catch(() => ({ rows: [] })),
  ]);

  const oaRows = Array.isArray(oa.rows)
    ? [...oa.rows]
        .filter((r: any) => typeof r?.visitors === 'number')
        .sort((a: any, b: any) => String(a.date).localeCompare(String(b.date)))
    : [];
  const lastOa = oaRows[oaRows.length - 1];
  const prevOa = oaRows[oaRows.length - 2];
  const visitors = typeof lastOa?.visitors === 'number' ? lastOa.visitors : null;
  const prevVisitors = typeof prevOa?.visitors === 'number' ? prevOa.visitors : null;
  const deltaPct =
    visitors != null && prevVisitors != null && prevVisitors > 0
      ? Math.round(((visitors - prevVisitors) / prevVisitors) * 100)
      : null;

  const prodRows = Array.isArray(prod.rows)
    ? [...prod.rows]
        .filter((r: any) => typeof r?.signups === 'number')
        .sort((a: any, b: any) => String(a.date).localeCompare(String(b.date)))
    : [];
  const matchProd =
    (lastOa?.date ? prodRows.find((r: any) => r.date === lastOa.date) : undefined) ??
    prodRows[prodRows.length - 1];
  const signups = typeof matchProd?.signups === 'number' ? matchProd.signups : null;

  return {
    key,
    label,
    date: lastOa?.date ?? matchProd?.date ?? null,
    visitors,
    deltaPct,
    signups,
  };
}

export async function readP0Pulse(): Promise<P0PulseSummary> {
  if (cachedPulse && Date.now() - cachedAt < 60_000) {
    return cachedPulse;
  }

  const featured = yihuimindConfig.dashboard.projects
    .filter((p) => p.featured !== false)
    .slice(0, 3);
  if (featured.length === 0) {
    return { latestDate: null, projects: [] };
  }
  const keys = featured.map((p) => p.key);

  try {
    const res = await queryDb(
      `SELECT s.project_id, s.metric, p.date::text AS date, p.value::float8 AS val
       FROM metric_series s
       JOIN metric_points p ON p.series_id = s.id
       WHERE s.project_id = ANY($1::text[])
         AND s.metric IN ('oa-daily.visitors', 'product-daily.signups')
         AND p.value IS NOT NULL
         AND p.date >= current_date - 30`,
      [keys],
    );
    if (res.rows.length > 0) {
      const maps = new Map<string, { v: Map<string, number>; s: Map<string, number> }>();
      for (const proj of featured) {
        maps.set(proj.key, { v: new Map(), s: new Map() });
      }
      for (const r of res.rows) {
        const entry = maps.get(String(r.project_id));
        if (!entry || typeof r.val !== 'number' || !Number.isFinite(r.val)) continue;
        if (r.metric === 'oa-daily.visitors') entry.v.set(r.date, r.val);
        else if (r.metric === 'product-daily.signups') entry.s.set(r.date, r.val);
      }
      const projects = featured.map((proj) => {
        const entry = maps.get(proj.key)!;
        return computePulseFromMaps(proj.key, proj.label, entry.v, entry.s);
      });
      const latestDate =
        projects
          .map((p) => p.date)
          .filter(Boolean)
          .sort()
          .pop() ?? null;
      cachedAt = Date.now();
      cachedPulse = { latestDate, projects };
      return cachedPulse;
    }
  } catch {
    // Fall back to local metrics JSON files
  }

  const root = path.resolve(/* turbopackIgnore: true */ process.cwd());
  const files = featured.flatMap((p) => [
    path.join(root, `src/data/metrics/${p.key}/oa-daily.json`),
    path.join(root, `src/data/metrics/${p.key}/product-daily.json`),
  ]);
  const sig = files.map(statSig).join('|');
  if (cachedPulse && cachedSig === sig) return cachedPulse;

  const projects = await Promise.all(
    featured.map((proj) => readProductPulse(root, proj.key, proj.label)),
  );
  const latestDate =
    projects
      .map((p) => p.date)
      .filter(Boolean)
      .sort()
      .pop() ?? null;

  cachedAt = Date.now();
  cachedSig = sig;
  cachedPulse = { latestDate, projects };
  return cachedPulse;
}
