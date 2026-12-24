import { spawn } from 'node:child_process';
import fsSync from 'node:fs';
import path from 'node:path';

if (typeof process.loadEnvFile === 'function') {
  for (const envName of ['.env.local', '.env']) {
    const envPath = path.join(process.cwd(), envName);
    if (fsSync.existsSync(envPath)) process.loadEnvFile(envPath);
  }
}

function isLoopbackBindHost(host) {
  const normalized = String(host ?? '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '');
  return normalized === '127.0.0.1' || normalized === 'localhost' || normalized === '::1';
}

const host = (process.env.YIHUIMIND_HOST ?? process.env.HOST ?? '127.0.0.1').trim() || '127.0.0.1';
const port = String(Number(process.env.YIHUIMIND_PORT ?? process.env.PORT ?? 4400) || 4400);
const authMode = (process.env.YIHUIMIND_AUTH_MODE ?? '').trim().toLowerCase();
const allowOpenNonLocal = process.env.YIHUIMIND_ALLOW_OPEN_NON_LOCAL === 'true';

if (!isLoopbackBindHost(host) && authMode === 'none' && !allowOpenNonLocal) {
  console.error(
    `[YihuiMind Security] Refusing to start with YIHUIMIND_AUTH_MODE=none on non-loopback host "${host}".\n` +
      'Bind to 127.0.0.1 for local-only access, configure YIHUIMIND_SERVICE_TOKENS / Cloudflare Access for public hosting,\n' +
      'or explicitly set YIHUIMIND_ALLOW_OPEN_NON_LOCAL=true only if protected by a trusted loopback port mapping or firewall.',
  );
  process.exit(1);
}

// `pnpm start` on this machine only should work without a .env file, like `pnpm dev` does.
// Any explicit auth setting wins, and the app still rejects non-loopback hosts and proxied requests.
const hasAuthConfig = Boolean(
  authMode || process.env.YIHUIMIND_SERVICE_TOKENS || process.env.YIHUIMIND_ACCESS_ISSUER,
);
const openLocally = isLoopbackBindHost(host) && !hasAuthConfig;

const childEnv = {
  ...process.env,
  HOSTNAME: host,
  YIHUIMIND_BIND_HOST: host,
  ...(openLocally ? { YIHUIMIND_AUTH_MODE: 'none' } : {}),
};

console.log(`YihuiMind production server listening on http://${host}:${port}`);

const child = spawn('next', ['start', '-H', host, '-p', port], {
  stdio: 'inherit',
  env: childEnv,
});

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    child.kill(signal);
  });
}

child.on('exit', (code) => {
  process.exit(code ?? 0);
});
