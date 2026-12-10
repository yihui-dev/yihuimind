#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import { yihuimindConfig } from '../../src/lib/config';
import { stableHash } from '../../src/lib/platform/service';

const root = process.cwd();
const dir = path.join(root, 'src/data/metrics');
const base = process.env.YIHUIMIND_API_URL;
const token = process.env.YIHUIMIND_SERVICE_TOKEN;

async function invoke(action: string, input: Record<string, unknown>) {
  if (!base || !token) throw new Error('Collector API URL and token are required');
  const url = new URL(base);
  if (url.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
    throw new Error('Remote service requires HTTPS');
  }
  const response = await fetch(new URL('/api/platform/invoke', url), {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, input }),
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data.code ?? 'import_failed');
  return data;
}

try {
  const manifest = await fs.readFile(path.join(dir, 'manifest.json'), 'utf8').then(JSON.parse);
  let changed = 0;
  let unchanged = 0;
  for (const project of yihuimindConfig.dashboard.projects) {
    const projectId = project.key;
    for (const bundleKey of [
      'oa-daily',
      'oa-breakdowns',
      'gsc-daily',
      'gsc-top',
      'product-daily',
      'feedback',
      'events-health',
      'funnel',
      'oa-sessions',
      'gsc-watch',
    ]) {
      const archiveRef = `src/data/metrics/${projectId}/${bundleKey}.json`;
      const payload = await fs
        .readFile(path.join(root, archiveRef), 'utf8')
        .then(JSON.parse)
        .catch((error) => {
          if (error.code === 'ENOENT') return null;
          throw error;
        });
      if (!payload) continue;
      const existing = await invoke('get_metric_bundle', { projectId, bundleKey });
      const hash = stableHash(payload);
      if (existing.bodyHash === hash) {
        unchanged++;
        continue;
      }
      await invoke('import_metric_bundle', {
        projectId,
        bundleKey,
        payload,
        archiveRef: process.env.YIHUIMIND_METRICS_ARCHIVE_REF ?? archiveRef,
        manifest: { ...manifest, canonicalArchiveRef: archiveRef },
        expectedVersion: existing.version,
        correctionReason: 'Completed canonical collector refresh; raw archives retained',
        idempotencyKey: `bundle:${projectId}:${bundleKey}:${hash}:${existing.version}`,
      });
      changed++;
    }
  }
  const manifestState = await invoke('get_metric_bundle', {
    projectId: '_global',
    bundleKey: 'manifest',
  });
  const manifestHash = stableHash(manifest);
  if (manifestState.bodyHash !== manifestHash) {
    await invoke('import_metric_bundle', {
      projectId: '_global',
      bundleKey: 'manifest',
      payload: manifest,
      archiveRef: process.env.YIHUIMIND_METRICS_ARCHIVE_REF ?? 'src/data/metrics/manifest.json',
      expectedVersion: manifestState.version,
      correctionReason: 'Collector coverage and source-state refresh',
      idempotencyKey: `manifest:${manifestHash}:${manifestState.version}`,
    });
  }
  console.log(JSON.stringify({ ok: true, changed, unchanged }));
} catch {
  console.error(
    'Metrics import failed; original file archives were retained. Credentials were not printed.',
  );
  process.exitCode = 1;
}
