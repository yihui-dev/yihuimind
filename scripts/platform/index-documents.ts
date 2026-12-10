/** Incrementally refresh metadata/search by body hash and soft-retire removed registry entries. */
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
const root = process.cwd();
if (!process.env.DATABASE_URL && typeof process.loadEnvFile === 'function') {
  for (const envName of ['.env.local', '.env']) {
    const envPath = path.join(root, envName);
    if (fsSync.existsSync(envPath)) process.loadEnvFile(envPath);
  }
}
const { withTransaction, closeDb } = await import('../../src/lib/db');
const { indexDocument } = await import('../../src/lib/platform/seed');
try {
  const entries = JSON.parse(await fs.readFile(path.join(root, 'src/data/documents.json'), 'utf8'));
  const activeIds = entries.map((e: any) => String(e.id));
  const result = await withTransaction(async (q) => {
    await q('SELECT pg_advisory_xact_lock(73629419)');
    const existingRows = (
      await q<{ id: string; body_hash: string; deleted_at: string | null }>(
        'SELECT id, body_hash, deleted_at FROM documents',
      )
    ).rows;
    const existingHashes = new Map<string, string>();
    for (const row of existingRows) {
      if (!row.deleted_at) existingHashes.set(String(row.id), String(row.body_hash));
    }
    let changed = 0;
    for (const entry of entries) if (await indexDocument(q, root, entry, existingHashes)) changed++;
    const retired =
      (
        await q(
          'UPDATE documents SET deleted_at=now(), version=version+1 WHERE deleted_at IS NULL AND NOT (id = ANY($1::text[]))',
          [activeIds],
        )
      ).rowCount ?? 0;
    return { changed, retired };
  });
  console.log(JSON.stringify({ indexed: entries.length, ...result }));
} catch {
  console.error('Document indexing failed; no credentials were printed.');
  process.exitCode = 1;
} finally {
  await closeDb();
}
