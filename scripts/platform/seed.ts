import fsSync from 'node:fs';
import path from 'node:path';

if (!process.env.DATABASE_URL && typeof process.loadEnvFile === 'function') {
  const root = process.cwd();
  for (const envName of ['.env.local', '.env']) {
    const envPath = path.join(root, envName);
    if (fsSync.existsSync(envPath)) process.loadEnvFile(envPath);
  }
}

const { seedWorkspace } = await import('../../src/lib/platform/seed');
const { closeDb } = await import('../../src/lib/db');

seedWorkspace(process.cwd())
  .then((result) => console.log(JSON.stringify(result)))
  .catch((error) => {
    console.error('Seed failed:', error instanceof Error ? error.message : 'unknown error');
    process.exitCode = 1;
  })
  .finally(closeDb);
