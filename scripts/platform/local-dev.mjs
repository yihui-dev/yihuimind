import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import fsSync from 'node:fs';
import path from 'node:path';
import { createLoopbackProxy } from './loopback-proxy.mjs';

if (typeof process.loadEnvFile === 'function') {
  for (const envName of ['.env.local', '.env']) {
    const envPath = path.join(process.cwd(), envName);
    if (fsSync.existsSync(envPath)) process.loadEnvFile(envPath);
  }
}

function resolveLocalDbInfo() {
  const modeEnv = (process.env.YIHUIMIND_DB_MODE ?? '').trim().toLowerCase();
  const rawUrl = (process.env.DATABASE_URL ?? '').trim();
  const isPg =
    modeEnv === 'postgres' || (modeEnv !== 'local' && /^postgres(?:ql)?:\/\//i.test(rawUrl));
  if (isPg) return { mode: 'postgres', dataDir: null, bridgePath: null };

  let dataDir;
  if (rawUrl === 'memory://' || rawUrl === 'pglite://:memory:' || rawUrl === 'pglite://memory') {
    return { mode: 'local', dataDir: 'memory://', bridgePath: null };
  }
  if (/^pglite:\/\//i.test(rawUrl)) {
    const sub = rawUrl.slice('pglite://'.length).trim();
    dataDir = path.resolve(process.cwd(), sub || '.yihuimind-data/pgdata');
  } else {
    dataDir = path.resolve(
      process.cwd(),
      process.env.YIHUIMIND_DATA_DIR?.trim() || '.yihuimind-data/pgdata',
    );
  }
  return { mode: 'local', dataDir, bridgePath: path.resolve(dataDir, '..', 'runtime.json') };
}

function mergeServiceTokens(existingRaw, extraEntry) {
  let list = [];
  if (existingRaw) {
    try {
      const parsed = JSON.parse(existingRaw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      // keep empty fallback if malformed
    }
  }
  return JSON.stringify([...list, extraEntry]);
}

const port = Number(
  process.env.YIHUIMIND_PORT ?? process.env.LOCAL_PORT ?? process.env.PORT ?? 4400,
);
const upstreamPort = Number(process.env.LOCAL_UPSTREAM_PORT ?? port + 1);
const secret = randomBytes(48).toString('hex');
const dbInfo = resolveLocalDbInfo();

const childEnv = {
  ...process.env,
  HOSTNAME: '127.0.0.1',
  YIHUIMIND_BIND_HOST: '127.0.0.1',
  YIHUIMIND_LOCAL_MODE: 'loopback',
  YIHUIMIND_LOCAL_PROXY_SECRET: secret,
  YIHUIMIND_LOCAL_ORIGINS: `http://localhost:${port},http://127.0.0.1:${port}`,
};

let bridgePath = null;
if (dbInfo.mode === 'local' && dbInfo.bridgePath) {
  const mcpBridgeToken = randomBytes(32).toString('hex');
  const mcpTokenDigest = createHash('sha256').update(mcpBridgeToken).digest('hex');
  childEnv.YIHUIMIND_SERVICE_TOKENS = mergeServiceTokens(process.env.YIHUIMIND_SERVICE_TOKENS, {
    id: 'local-stdio-bridge',
    sha256: mcpTokenDigest,
    scopes: ['read', 'projects:write', 'marketing:write', 'metrics:write', 'sync:write'],
  });
  bridgePath = dbInfo.bridgePath;
  fsSync.mkdirSync(path.dirname(bridgePath), { recursive: true });
  fsSync.writeFileSync(
    bridgePath,
    `${JSON.stringify({ pid: process.pid, url: `http://127.0.0.1:${port}`, token: mcpBridgeToken, dataDir: dbInfo.dataDir }, null, 2)}\n`,
    { mode: 0o600 },
  );
}

function cleanupBridge() {
  if (!bridgePath) return;
  try {
    const raw = fsSync.readFileSync(bridgePath, 'utf8');
    const parsed = JSON.parse(raw);
    if (parsed?.pid === process.pid) {
      fsSync.unlinkSync(bridgePath);
    }
  } catch {
    // already cleaned up
  }
}

const proxy = createLoopbackProxy({ port, upstreamPort, secret });
proxy.on('error', (error) => {
  cleanupBridge();
  console.error(
    error.code === 'EADDRINUSE'
      ? `\n端口 ${port} 已被占用，换一个端口即可 / Port ${port} is in use, pick another:\n  YIHUIMIND_PORT=4500 pnpm dev\n`
      : error,
  );
  process.exit(1);
});
proxy.listen(port, '127.0.0.1', () => {
  const dbLabel =
    dbInfo.mode === 'postgres' ? 'PostgreSQL (DATABASE_URL)' : `local PGlite (${dbInfo.dataDir})`;
  console.log(`YihuiMind local dev ready at http://localhost:${port}`);
  console.log(`Database mode: ${dbLabel}`);
});

const child = spawn(
  'next',
  ['dev', '--webpack', '--hostname', '127.0.0.1', '--port', String(upstreamPort)],
  {
    stdio: 'inherit',
    env: childEnv,
  },
);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    cleanupBridge();
    child.kill(signal);
    proxy.close();
  });
}
child.on('exit', (code) => {
  cleanupBridge();
  proxy.close();
  process.exitCode = code ?? 1;
});
