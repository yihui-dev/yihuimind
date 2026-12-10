import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { PGlite } from '@electric-sql/pglite';
import type { QueryFn } from '../db';
import { resolveWorkspaceRoot } from './config';

export type LocalBootstrapResult = {
  wasFresh: boolean;
  appliedMigrations: number;
  seeded: boolean;
};

function makeRawQuery(db: PGlite): QueryFn {
  return async <Row extends Record<string, any> = Record<string, any>>(
    sql: string,
    params?: unknown[],
  ) => {
    const result =
      params && params.length > 0 ? await db.query<Row>(sql, params) : await db.query<Row>(sql);
    return {
      rows: result.rows,
      rowCount:
        (result as { rowCount?: number | null; affectedRows?: number }).rowCount ??
        result.affectedRows ??
        result.rows.length,
    };
  };
}

/**
 * Applies SQL migrations from db/migrations/*.sql on a local PGlite instance
 * using the exact same checksum table as scripts/platform/migrate.mjs.
 * When the database is brand-new (0 prior migrations) and autoSeed is enabled,
 * it also seeds the starter demo workspace in the same initialization pass.
 */
export async function bootstrapLocalPglite(
  db: PGlite,
  options: { root?: string; autoSeed?: boolean; dataDir?: string } = {},
): Promise<LocalBootstrapResult> {
  const root = resolveWorkspaceRoot(options.root);
  const migrationsDir = path.resolve(root, 'db/migrations');

  await db.exec(
    'CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())',
  );

  const countRes = await db.query<{ c: number }>(
    'SELECT count(*)::int AS c FROM schema_migrations',
  );
  const wasFresh = Number(countRes.rows[0]?.c ?? 0) === 0;

  const files = (await fs.readdir(migrationsDir)).filter((f) => f.endsWith('.sql')).sort();

  let appliedMigrations = 0;
  for (const file of files) {
    const sql = await fs.readFile(path.join(migrationsDir, file), 'utf8');
    const checksum = createHash('sha256').update(sql).digest('hex');
    const existing = await db.query<{ checksum: string }>(
      'SELECT checksum FROM schema_migrations WHERE version=$1',
      [file],
    );
    if (existing.rows.length > 0) {
      if (existing.rows[0].checksum !== checksum) {
        throw new Error(`Migration checksum mismatch: ${file}`);
      }
      continue;
    }

    await db.exec('BEGIN');
    try {
      await db.exec(sql);
      await db.query('INSERT INTO schema_migrations(version,checksum) VALUES($1,$2)', [
        file,
        checksum,
      ]);
      await db.exec('COMMIT');
      appliedMigrations++;
    } catch (error) {
      await db.exec('ROLLBACK').catch(() => {});
      throw error;
    }
  }

  let seeded = false;
  if (wasFresh && options.autoSeed) {
    const { seedWorkspaceWithQuery } = await import('./seed');
    const rawQuery = makeRawQuery(db);
    await db.exec('BEGIN');
    try {
      await seedWorkspaceWithQuery(rawQuery, root);
      await db.exec('COMMIT');
      seeded = true;
    } catch (error) {
      await db.exec('ROLLBACK').catch(() => {});
      throw error;
    }
  }

  if (appliedMigrations > 0 || seeded) {
    const target = options.dataDir ?? 'memory://';
    console.error(
      `[YihuiMind] Local PGlite ready (${target}): ${appliedMigrations} migrations applied${seeded ? ', starter workspace seeded' : ''}`,
    );
  }

  return { wasFresh, appliedMigrations, seeded };
}
