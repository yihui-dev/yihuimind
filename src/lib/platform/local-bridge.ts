import fs from 'node:fs/promises';
import path from 'node:path';
import { hashDataDir } from './config';

export type LocalBridgeTarget = {
  url: string;
  token?: string;
};

type RuntimeBridgeFile = {
  pid?: number;
  url?: string;
  token?: string;
  dataDir?: string;
};

function isPidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error: any) {
    return error?.code === 'EPERM';
  }
}

async function probeHealth(url: string, timeoutMs = 1200): Promise<Record<string, any> | null> {
  try {
    const response = await fetch(new URL('/api/health', url), {
      method: 'GET',
      signal: AbortSignal.timeout(timeoutMs),
    });
    if (!response.ok) return null;
    return (await response.json().catch(() => ({}))) as Record<string, any>;
  } catch {
    return null;
  }
}

/**
 * Detects whether a local YihuiMind web server is currently holding the same
 * PGlite data directory so CLI / stdio MCP tools can seamlessly forward
 * calls over loopback HTTP instead of colliding on the embedded file lock.
 */
export async function findActiveLocalBridge(dataDir?: string): Promise<LocalBridgeTarget | null> {
  if (!dataDir || dataDir === 'memory://') return null;
  const resolvedDir = path.resolve(dataDir);
  const bridgePath = path.resolve(resolvedDir, '..', 'runtime.json');

  try {
    const raw = await fs.readFile(bridgePath, 'utf8');
    const parsed = JSON.parse(raw) as RuntimeBridgeFile;
    if (
      parsed.url &&
      parsed.dataDir &&
      path.resolve(parsed.dataDir) === resolvedDir &&
      typeof parsed.pid === 'number' &&
      isPidAlive(parsed.pid)
    ) {
      const health = await probeHealth(parsed.url, 1200);
      if (health && health.status === 'ok') {
        return { url: parsed.url, token: parsed.token || undefined };
      }
    }
  } catch {
    // No valid runtime.json bridge file; try open-auth loopback fallback below.
  }

  const fallbackPort = Number(
    process.env.YIHUIMIND_PORT ?? process.env.LOCAL_PORT ?? process.env.PORT ?? 4400,
  );
  if (Number.isInteger(fallbackPort) && fallbackPort > 0 && fallbackPort < 65536) {
    const fallbackUrl = `http://127.0.0.1:${fallbackPort}`;
    const health = await probeHealth(fallbackUrl, 600);
    if (
      health &&
      health.status === 'ok' &&
      health.dbMode === 'local' &&
      health.dataHash === hashDataDir(resolvedDir)
    ) {
      return { url: fallbackUrl };
    }
  }

  return null;
}

export async function invokeViaHttp(
  target: LocalBridgeTarget,
  action: string,
  input: Record<string, unknown>,
): Promise<unknown> {
  const url = new URL(target.url);
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) {
    throw new Error('Remote service endpoints must use HTTPS');
  }

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (target.token) {
    headers.Authorization = `Bearer ${target.token}`;
  } else {
    headers.Origin = url.origin;
  }

  const delays = [0, 350, 1200];
  let lastErr: unknown;
  for (let i = 0; i < delays.length; i++) {
    if (delays[i] > 0) await new Promise((r) => setTimeout(r, delays[i]));
    try {
      const response = await fetch(new URL('/api/platform/invoke', url), {
        method: 'POST',
        headers,
        body: JSON.stringify({ action, input }),
        signal: AbortSignal.timeout(25000),
      });
      if (response.status >= 502 && response.status <= 504 && i < delays.length - 1) continue;
      const data = await response.json();
      if (!response.ok) {
        const error = Object.assign(new Error(data.error ?? `HTTP ${response.status}`), {
          status: response.status,
          code: data.code,
          details: data.details,
        });
        throw error;
      }
      return data;
    } catch (err: any) {
      lastErr = err;
      if (err?.status && err.status < 500) throw err;
      if (i === delays.length - 1) throw err;
    }
  }
  throw lastErr;
}
