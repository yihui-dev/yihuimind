import { createHash } from 'node:crypto';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import pg from 'pg';

function ensureEnvLoaded() {
  if (
    !process.env.DATABASE_URL &&
    !process.env.MIGRATION_DATABASE_URL &&
    !process.env.YIHUIMIND_DB_MODE &&
    typeof process.loadEnvFile === 'function'
  ) {
    const root = process.cwd();
    for (const envName of ['.env.local', '.env']) {
      const envPath = path.join(root, envName);
      if (fsSync.existsSync(envPath)) process.loadEnvFile(envPath);
    }
  }
}

function isPostgresUrl(value) {
  return typeof value === 'string' && /^postgres(?:ql)?:\/\//i.test(value.trim());
}

function resolveMigrateTarget(overrideUrl) {
  if (!overrideUrl) ensureEnvLoaded();
  const requestedMode = (process.env.YIHUIMIND_DB_MODE ?? '').trim().toLowerCase();
  const rawUrl = (
    overrideUrl ??
    process.env.MIGRATION_DATABASE_URL ??
    process.env.DATABASE_URL ??
    ''
  ).trim();

  if (requestedMode === 'postgres' || (requestedMode !== 'local' && isPostgresUrl(rawUrl))) {
    if (!isPostgresUrl(rawUrl)) {
      throw new Error(
        'DATABASE_URL (postgresql://...) is required when YIHUIMIND_DB_MODE=postgres',
      );
    }
    return { mode: 'postgres', databaseUrl: rawUrl };
  }

  if (rawUrl === 'memory://' || rawUrl === 'pglite://:memory:' || rawUrl === 'pglite://memory') {
    return { mode: 'local', isMemory: true, dataDir: 'memory://' };
  }
  if (/^pglite:\/\//i.test(rawUrl)) {
    const sub = rawUrl.slice('pglite://'.length).trim();
    const dataDir = path.resolve(process.cwd(), sub || '.yihuimind-data/pgdata');
    return { mode: 'local', isMemory: false, dataDir };
  }
  if (requestedMode !== 'local' && rawUrl) {
    throw new Error(`Unsupported DATABASE_URL scheme for migrate: ${rawUrl}`);
  }
  const configuredDir = process.env.YIHUIMIND_DATA_DIR?.trim();
  const dataDir = path.resolve(process.cwd(), configuredDir || '.yihuimind-data/pgdata');
  return { mode: 'local', isMemory: false, dataDir };
}

async function migratePostgres(databaseUrl) {
  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock(73629417)');
    await client.query(
      'CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const dir = path.resolve(import.meta.dirname, '../../db/migrations');
    for (const file of (await fs.readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
      const sql = await fs.readFile(path.join(dir, file), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const existing = await client.query(
        'SELECT checksum FROM schema_migrations WHERE version=$1',
        [file],
      );
      if (existing.rows.length) {
        if (existing.rows[0].checksum !== checksum)
          throw new Error(`Migration checksum mismatch: ${file}`);
        continue;
      }
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO schema_migrations(version,checksum) VALUES($1,$2)', [
          file,
          checksum,
        ]);
        await client.query('COMMIT');
      } catch (error) {
        await client.query('ROLLBACK');
        throw error;
      }
    }
  } finally {
    await client.query('SELECT pg_advisory_unlock(73629417)').catch(() => {});
    await client.end();
  }
}

async function migratePglite(target) {
  const { PGlite } = await import('@electric-sql/pglite');
  if (!target.isMemory) {
    await fs.mkdir(target.dataDir, { recursive: true });
  }
  const db = new PGlite(target.isMemory ? undefined : target.dataDir);
  await db.waitReady;
  try {
    await db.exec(
      'CREATE TABLE IF NOT EXISTS schema_migrations (version text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())',
    );
    const dir = path.resolve(import.meta.dirname, '../../db/migrations');
    for (const file of (await fs.readdir(dir)).filter((f) => f.endsWith('.sql')).sort()) {
      const sql = await fs.readFile(path.join(dir, file), 'utf8');
      const checksum = createHash('sha256').update(sql).digest('hex');
      const existing = await db.query('SELECT checksum FROM schema_migrations WHERE version=$1', [
        file,
      ]);
      if (existing.rows.length) {
        if (existing.rows[0].checksum !== checksum)
          throw new Error(`Migration checksum mismatch: ${file}`);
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
      } catch (error) {
        await db.exec('ROLLBACK').catch(() => {});
        throw error;
      }
    }
  } finally {
    await db.close();
  }
}

export async function migrate(databaseUrl) {
  const target = resolveMigrateTarget(databaseUrl);
  if (target.mode === 'postgres') {
    await migratePostgres(target.databaseUrl);
  } else {
    await migratePglite(target);
  }
  return target;
}

if (process.argv[1] === import.meta.filename) {
  migrate()
    .then((target) => {
      const label = target.mode === 'postgres' ? 'PostgreSQL' : `local PGlite (${target.dataDir})`;
      console.log(`Migrations applied (${label})`);
    })
    .catch((err) => {
      console.error('Migration failed:', err instanceof Error ? err.message : 'unknown error');
      process.exitCode = 1;
    });
}
