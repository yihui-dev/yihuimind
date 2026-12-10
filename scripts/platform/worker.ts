#!/usr/bin/env node
import { runLocalAdapter } from './local-adapter';

// The same worker is deployable on a trusted Mac adapter. Linux queue maintenance never impersonates a Mac.
const providers = (process.env.YIHUIMIND_WORKER_PROVIDERS ?? '').split(',').filter(Boolean);
if (
  providers.length &&
  process.platform !== 'darwin' &&
  process.env.YIHUIMIND_ALLOW_NONMAC_ADAPTER !== 'true'
) {
  throw new Error(
    'Local CLI adapters are disabled on Linux. Run the trusted Mac worker or explicitly configure a supported adapter host.',
  );
}

let stopping = false;
process.on('SIGTERM', () => {
  stopping = true;
});
process.on('SIGINT', () => {
  stopping = true;
});

do {
  for (const provider of providers) {
    try {
      await runLocalAdapter({ provider, mode: provider === 'markdown' ? 'from-md' : 'pull' });
      await runLocalAdapter({
        provider,
        mode: 'push',
        apply: process.env.YIHUIMIND_SYNC_WRITE_ENABLED === 'true',
      });
    } catch {
      console.error(
        JSON.stringify({
          provider,
          status: 'failed',
          message: 'Adapter cycle failed; pending jobs remain in the queue',
        }),
      );
    }
  }
  if (process.argv.includes('--once')) break;
  await new Promise((resolve) =>
    setTimeout(resolve, Math.max(1000, Number(process.env.YIHUIMIND_WORKER_INTERVAL_MS) || 10000)),
  );
} while (!stopping);
