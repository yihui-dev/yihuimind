import { createHash } from 'node:crypto';
import fsSync from 'node:fs';
import path from 'node:path';

export type DbMode = 'local' | 'postgres';

export function resolveWorkspaceRoot(hint?: string): string {
  const candidates = [
    hint,
    process.env.YIHUIMIND_WORKSPACE_ROOT,
    process.cwd(),
    path.resolve(process.cwd(), '../..'),
  ].filter((value): value is string => Boolean(value && value.trim()));

  for (const dir of candidates) {
    const resolved = path.resolve(dir);
    if (fsSync.existsSync(path.join(resolved, 'db', 'migrations'))) {
      return resolved;
    }
  }
  return path.resolve(hint || process.cwd());
}

export type DbConfig = {
  mode: DbMode;
  /** Canonical connection identifier: postgresql://..., pglite:///abs/path, or memory:// */
  databaseUrl: string;
  /** Resolved local filesystem path (or 'memory://') when mode === 'local' */
  dataDir?: string;
  /** Short hash of dataDir for safe local runtime matching without exposing paths */
  dataHash?: string;
  isMemory: boolean;
  /** Auto-apply migrations and seed a brand-new local PGlite workspace on first boot */
  autoBootstrap: boolean;
  /** Owner-only runtime bridge file written by local web server in PGlite mode */
  runtimeBridgePath?: string;
};

function defaultLocalDataDir(): string {
  const workspaceRoot = resolveWorkspaceRoot();
  const configured = process.env.YIHUIMIND_DATA_DIR?.trim();
  if (configured) return path.resolve(workspaceRoot, configured);
  return path.resolve(workspaceRoot, '.yihuimind-data/pgdata');
}

function isPostgresUrl(value: string): boolean {
  return /^postgres(?:ql)?:\/\//i.test(value);
}

function parseLocalTarget(rawUrl?: string): {
  dataDir: string;
  isMemory: boolean;
  databaseUrl: string;
} {
  const trimmed = rawUrl?.trim() ?? '';
  if (!trimmed) {
    const dataDir = defaultLocalDataDir();
    return { dataDir, isMemory: false, databaseUrl: `pglite://${dataDir}` };
  }
  if (trimmed === 'memory://' || trimmed === 'pglite://:memory:' || trimmed === 'pglite://memory') {
    return { dataDir: 'memory://', isMemory: true, databaseUrl: 'memory://' };
  }
  if (/^pglite:\/\//i.test(trimmed)) {
    const target = trimmed.slice('pglite://'.length).trim();
    if (!target || target === ':memory:' || target === 'memory') {
      return { dataDir: 'memory://', isMemory: true, databaseUrl: 'memory://' };
    }
    const dataDir = path.resolve(process.cwd(), target);
    return { dataDir, isMemory: false, databaseUrl: `pglite://${dataDir}` };
  }
  const dataDir = path.resolve(process.cwd(), trimmed);
  return { dataDir, isMemory: false, databaseUrl: `pglite://${dataDir}` };
}

export function hashDataDir(dataDir: string): string {
  return createHash('sha256').update(dataDir).digest('hex').slice(0, 16);
}

export function resolveDbConfig(overrideUrl?: string): DbConfig {
  const requestedMode = (process.env.YIHUIMIND_DB_MODE ?? '').trim().toLowerCase();
  const rawUrl = (overrideUrl ?? process.env.DATABASE_URL ?? '').trim();

  if (
    requestedMode &&
    requestedMode !== 'local' &&
    requestedMode !== 'postgres' &&
    requestedMode !== 'auto'
  ) {
    throw new Error(
      `Invalid YIHUIMIND_DB_MODE "${requestedMode}". Expected "local", "postgres", or "auto".`,
    );
  }

  const usePostgres =
    requestedMode === 'postgres' || (requestedMode !== 'local' && isPostgresUrl(rawUrl));

  if (usePostgres) {
    if (!rawUrl || !isPostgresUrl(rawUrl)) {
      throw new Error(
        'DATABASE_URL (postgresql://...) is required when YIHUIMIND_DB_MODE=postgres',
      );
    }
    return {
      mode: 'postgres',
      databaseUrl: rawUrl,
      isMemory: false,
      autoBootstrap: false,
    };
  }

  if (
    requestedMode !== 'local' &&
    rawUrl &&
    !/^pglite:\/\//i.test(rawUrl) &&
    rawUrl !== 'memory://'
  ) {
    throw new Error(
      'Unsupported DATABASE_URL scheme. Use postgresql://... for PostgreSQL, pglite://<path> / memory:// for local PGlite, or leave DATABASE_URL unset for default local mode.',
    );
  }

  const local = parseLocalTarget(rawUrl && !isPostgresUrl(rawUrl) ? rawUrl : undefined);
  const autoBootstrap =
    process.env.YIHUIMIND_AUTO_BOOTSTRAP !== 'false' && process.env.NODE_ENV !== 'test';

  return {
    mode: 'local',
    databaseUrl: local.databaseUrl,
    dataDir: local.dataDir,
    dataHash: hashDataDir(local.dataDir),
    isMemory: local.isMemory,
    autoBootstrap,
    runtimeBridgePath: local.isMemory
      ? undefined
      : path.resolve(local.dataDir, '..', 'runtime.json'),
  };
}

/** Runtime configuration is separate from build-time Next configuration. No secrets are logged. */
export function runtimeConfig() {
  const db = resolveDbConfig();
  const localCapEnv = process.env.YIHUIMIND_LOCAL_CAPABILITIES;
  return {
    ...db,
    dbMode: db.mode,
    poolSize: Math.max(1, Math.min(30, Number(process.env.DATABASE_POOL_SIZE) || 8)),
    statementTimeoutMs: Math.max(1000, Number(process.env.DATABASE_STATEMENT_TIMEOUT_MS) || 15000),
    localCapabilities: process.platform === 'darwin' && localCapEnv !== 'false',
  };
}
