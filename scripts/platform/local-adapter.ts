#!/usr/bin/env node
import { randomUUID } from 'node:crypto';
import { MarkdownAdapter, listAllPosts, type Invoke } from './adapters';
import { stableHash } from '../../src/lib/platform/service';

const getArg = (name: string, fallback: string) => {
  const index = process.argv.indexOf(name);
  return index < 0 ? fallback : (process.argv[index + 1] ?? fallback);
};

async function invokeRemoteWithRetry(
  base: string,
  token: string,
  action: string,
  input: Record<string, unknown>,
) {
  const url = new URL(base);
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
    throw new Error('Remote endpoint requires HTTPS');
  }
  const endpoint = new URL('/api/platform/invoke', base);
  const delays = [0, 350, 1200, 3000];
  let lastError: unknown;
  for (let attempt = 0; attempt < delays.length; attempt++) {
    if (delays[attempt] > 0) await new Promise((r) => setTimeout(r, delays[attempt]));
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, input }),
        signal: AbortSignal.timeout(30000),
      });
      if (response.status >= 502 && response.status <= 504 && attempt < delays.length - 1) {
        lastError = new Error(`HTTP ${response.status}`);
        continue;
      }
      const result = await response.json();
      if (!response.ok) throw new Error(`${result.code ?? 'service_error'}: ${result.error}`);
      return result;
    } catch (err: any) {
      lastError = err;
      const causeCode = err?.cause?.code ?? '';
      const isNetworkFailure =
        err?.name === 'TypeError' ||
        err?.name === 'TimeoutError' ||
        /fetch failed|network|socket|ECONN|ETIMEDOUT|UND_ERR/i.test(
          `${err?.message ?? ''} ${causeCode}`,
        );
      if (!isNetworkFailure || attempt === delays.length - 1) {
        const detail = causeCode ? ` (${causeCode})` : '';
        throw new Error(`${err?.message ?? 'invoke_failed'}${detail}`);
      }
    }
  }
  throw lastError;
}

export async function runLocalAdapter(
  options: {
    mode?: string;
    provider?: string;
    apply?: boolean;
    invoke?: Invoke;
    root?: string;
  } = {},
) {
  const mode = options.mode ?? getArg('--mode', 'check');
  const provider = options.provider ?? getArg('--provider', 'markdown');
  if (provider !== 'markdown') throw new Error('Only the markdown provider is built in');
  if (!['check', 'pull', 'push', 'from-md'].includes(mode)) {
    throw new Error('Mode must be check, pull, push or from-md');
  }
  const base = process.env.YIHUIMIND_API_URL;
  const token = process.env.YIHUIMIND_SERVICE_TOKEN;
  const invoke: Invoke =
    options.invoke ??
    (async (action, input) => {
      if (!base || !token)
        throw new Error('YIHUIMIND_API_URL and YIHUIMIND_SERVICE_TOKEN are required');
      return invokeRemoteWithRetry(base, token, action, input);
    });
  const adapter = new MarkdownAdapter(
    options.root ?? process.env.YIHUIMIND_CONTENT_ROOT ?? process.cwd(),
  );
  if (mode === 'check') return invoke('get_sync_status', {});
  if (mode === 'pull' || mode === 'from-md') {
    const posts = await listAllPosts(invoke);
    const pages = [
      {
        ok: true,
        pageToken: null,
        nextPageToken: null,
        hasMore: false,
        records: (await Promise.all(posts.map((post) => adapter.read(post)))).filter(Boolean),
      },
    ];
    return invoke('sync_pull', {
      provider,
      pages,
      allowDeletions: false,
      idempotencyKey: randomUUID(),
    });
  }
  const apply =
    options.apply ??
    (process.argv.includes('--apply') || process.env.YIHUIMIND_SYNC_WRITE_ENABLED === 'true');
  if (!apply) {
    return {
      preview: true,
      message:
        'Set --apply or YIHUIMIND_SYNC_WRITE_ENABLED=true to process the external-write queue',
      status: await invoke('get_sync_status', {}),
    };
  }
  const { jobs } = await invoke('sync_claim', {
    provider,
    limit: 20,
    idempotencyKey: randomUUID(),
  });
  const results = [];
  for (const job of jobs) {
    job.assertLease = () =>
      invoke('sync_heartbeat', {
        id: job.id,
        leaseToken: job.leaseToken,
        idempotencyKey: randomUUID(),
      });
    const renewal = setInterval(() => job.assertLease().catch(() => {}), 30000);
    try {
      const receipt = await adapter.write(job);
      const input = {
        id: job.id,
        leaseToken: job.leaseToken,
        ok: true,
        fieldsHash: stableHash(job.fields),
        ...receipt,
        idempotencyKey: `ack:${job.id}:${job.leaseToken}`,
      };
      results.push(await invoke('sync_ack', input));
    } catch (error) {
      results.push(
        await invoke('sync_ack', {
          id: job.id,
          leaseToken: job.leaseToken,
          ok: false,
          error: error instanceof Error ? error.message : 'Adapter failed',
          idempotencyKey: `fail:${job.id}:${job.leaseToken}`,
        }),
      );
    } finally {
      clearInterval(renewal);
    }
  }
  return { provider, processed: results.length, results };
}

if (
  process.argv[1] === import.meta.filename &&
  /local-adapter\.(?:ts|mjs)$/.test(import.meta.filename)
) {
  runLocalAdapter()
    .then((result) => console.log(JSON.stringify(result)))
    .catch(() => {
      console.error(
        'Local adapter failed. Check authentication, conflict status and local adapter configuration; credentials were not printed.',
      );
      process.exitCode = 1;
    });
}
