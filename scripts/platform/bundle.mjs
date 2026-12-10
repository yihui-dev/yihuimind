import { build } from 'esbuild';
await build({
  entryPoints: {
    worker: 'scripts/platform/worker.ts',
    'mcp-stdio': 'scripts/platform/mcp-stdio.ts',
    'local-adapter': 'scripts/platform/local-adapter.ts',
    seed: 'scripts/platform/seed.ts',
    'index-documents': 'scripts/platform/index-documents.ts',
    'import-metrics': 'scripts/platform/import-metrics.ts',
  },
  outdir: 'dist/platform',
  outExtension: { '.js': '.mjs' },
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  packages: 'bundle',
  external: ['pg', '@electric-sql/pglite'],
  banner: {
    js: "import {createRequire as __ymCreateRequire} from 'node:module'; const require=__ymCreateRequire(import.meta.url);",
  },
  logLevel: 'info',
});
