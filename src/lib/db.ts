import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs/promises';
import { Pool, type QueryResultRow } from 'pg';
import type { PGlite } from '@electric-sql/pglite';
import { runtimeConfig, type DbMode } from './platform/config';

export type QueryFn = <Row extends QueryResultRow = QueryResultRow>(
  sql: string,
  params?: unknown[],
) => Promise<{ rows: Row[]; rowCount?: number | null }>;

type GlobalDbState = {
  key?: string;
  mode?: DbMode;
  pool?: Pool;
  pglite?: PGlite;
  pgliteReady?: Promise<PGlite>;
  lockTail: Promise<void>;
  lockStore: AsyncLocalStorage<PGlite>;
};

const GLOBAL_DB_KEY = Symbol.for('yihuimind.db.state');

function getGlobalState(): GlobalDbState {
  const g = globalThis as Record<symbol, GlobalDbState | undefined>;
  if (!g[GLOBAL_DB_KEY]) {
    g[GLOBAL_DB_KEY] = { lockTail: Promise.resolve(), lockStore: new AsyncLocalStorage<PGlite>() };
  }
  return g[GLOBAL_DB_KEY]!;
}

export function getDbMode(): DbMode {
  return runtimeConfig().dbMode;
}

/**
 * Returns the underlying pg.Pool in PostgreSQL mode.
 * Internal platform code should prefer queryDb / withDb / withTransaction so both
 * local PGlite and PostgreSQL work transparently.
 */
export function getPool(): Pool {
  const config = runtimeConfig();
  if (config.dbMode !== 'postgres') {
    throw new Error(
      'getPool() is only available in PostgreSQL mode; use queryDb / withDb / withTransaction instead.',
    );
  }
  const state = getGlobalState();
  if (!state.pool || state.key !== config.databaseUrl) {
    state.key = config.databaseUrl;
    state.mode = 'postgres';
    state.pool = new Pool({
      connectionString: config.databaseUrl,
      max: config.poolSize,
      connectionTimeoutMillis: 10000,
      statement_timeout: config.statementTimeoutMs,
      application_name: 'yihuimind',
    });
  }
  return state.pool;
}

async function ensurePglite(): Promise<PGlite> {
  const config = runtimeConfig();
  const state = getGlobalState();
  if (state.pglite && state.key === config.databaseUrl) {
    return state.pglite;
  }
  if (state.pgliteReady && state.key === config.databaseUrl) {
    return state.pgliteReady;
  }

  state.key = config.databaseUrl;
  state.mode = 'local';
  const initPromise = (async () => {
    const { PGlite: PGliteCtor } = await import('@electric-sql/pglite');
    if (!config.isMemory && config.dataDir) {
      await fs.mkdir(config.dataDir, { recursive: true });
    }
    const db = new PGliteCtor(config.isMemory ? undefined : config.dataDir);
    await db.waitReady;
    if (config.autoBootstrap) {
      const { bootstrapLocalPglite } = await import('./platform/local-bootstrap');
      await bootstrapLocalPglite(db, {
        autoSeed: true,
        dataDir: config.dataDir,
      });
    }
    state.pglite = db;
    return db;
  })();

  state.pgliteReady = initPromise;
  try {
    return await initPromise;
  } catch (error) {
    if (state.pgliteReady === initPromise) {
      state.pgliteReady = undefined;
      state.pglite = undefined;
      state.key = undefined;
    }
    throw error;
  }
}

async function withPgliteLock<T>(fn: (db: PGlite) => Promise<T>): Promise<T> {
  const state = getGlobalState();
  const held = state.lockStore.getStore();
  if (held) {
    return fn(held);
  }
  const db = await ensurePglite();
  const prev = state.lockTail;
  let release!: () => void;
  state.lockTail = new Promise<void>((resolve) => {
    release = resolve;
  });
  await prev;
  try {
    return await state.lockStore.run(db, () => fn(db));
  } finally {
    release();
  }
}

function makePgliteQuery(db: PGlite): QueryFn {
  return async <Row extends QueryResultRow = QueryResultRow>(sql: string, params?: unknown[]) => {
    const res =
      params && params.length > 0 ? await db.query<Row>(sql, params) : await db.query<Row>(sql);
    const rowCount =
      (res as { rowCount?: number | null; affectedRows?: number }).rowCount ??
      res.affectedRows ??
      res.rows.length;
    return { rows: res.rows, rowCount };
  };
}

/** Execute a single query in either local PGlite or PostgreSQL mode. */
export async function queryDb<Row extends QueryResultRow = QueryResultRow>(
  sql: string,
  params?: unknown[],
): Promise<{ rows: Row[]; rowCount?: number | null }> {
  const config = runtimeConfig();
  if (config.dbMode === 'postgres') {
    return getPool().query<Row>(sql, params);
  }
  return withPgliteLock((db) => makePgliteQuery(db)<Row>(sql, params));
}

/** Schema migrations are an explicit deployment step in PostgreSQL mode; local PGlite auto-bootstraps on first run. */
export async function withDb<T>(fn: (query: QueryFn) => Promise<T>): Promise<T> {
  const config = runtimeConfig();
  if (config.dbMode === 'postgres') {
    const client = await getPool().connect();
    try {
      return await fn((sql, params) => client.query(sql, params));
    } finally {
      client.release();
    }
  }
  return withPgliteLock((db) => fn(makePgliteQuery(db)));
}

export async function withTransaction<T>(fn: (query: QueryFn) => Promise<T>): Promise<T> {
  return withDb(async (query) => {
    await query('BEGIN');
    try {
      const result = await fn(query);
      await query('COMMIT');
      return result;
    } catch (error) {
      await query('ROLLBACK');
      throw error;
    }
  });
}

export async function closeDb() {
  const state = getGlobalState();
  const prevLock = state.lockTail;
  await prevLock.catch(() => {});

  if (state.pool) {
    const pool = state.pool;
    state.pool = undefined;
    await pool.end();
  }
  if (state.pglite || state.pgliteReady) {
    const db = state.pglite ?? (await state.pgliteReady?.catch(() => undefined));
    state.pglite = undefined;
    state.pgliteReady = undefined;
    if (db) {
      await db.close();
    }
  }
  state.key = undefined;
  state.mode = undefined;
}
