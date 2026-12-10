#!/usr/bin/env node
/**
 * Register or update a workspace document and sync the PostgreSQL search index (file-locked).
 *
 * Usage:
 *   pnpm doc:add "content/docs/acme-studio/launch-plan.md" [--title "..."] [--type "Launch Plan"] [--summary "..."] [--tags "Acme,Launch"]
 */
import { registerWorkspaceDocument } from '../src/lib/platform/doc-registry';

function parseCli(argv: string[]) {
  let filePath = '';
  let id: string | undefined;
  let title: string | undefined;
  let type: string | undefined;
  let summary: string | undefined;
  let updatedAt: string | undefined;
  let tags: string[] | undefined;
  let skipDb = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--help' || arg === '-h') {
      console.log(
        '用法: pnpm doc:add <content/docs/{project}/...> [--title "..."] [--type "..."] [--summary "..."] [--tags "a,b"] [--id "..."] [--date YYYY-MM-DD] [--skip-db]',
      );
      process.exit(0);
    }
    if (arg === '--skip-db') {
      skipDb = true;
      continue;
    }
    if (arg.startsWith('--')) {
      const val = argv[++i];
      if (val === undefined) throw new Error(`参数缺少值: ${arg}`);
      if (arg === '--file') filePath = val;
      else if (arg === '--id') id = val;
      else if (arg === '--title') title = val;
      else if (arg === '--type') type = val;
      else if (arg === '--summary') summary = val;
      else if (arg === '--date' || arg === '--updated-at') updatedAt = val;
      else if (arg === '--tags')
        tags = val
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
      else throw new Error(`未知参数: ${arg}`);
    } else if (!filePath) {
      filePath = arg;
    }
  }

  if (!filePath) {
    throw new Error('请提供文档路径，例如: pnpm doc:add "content/docs/acme-studio/launch-plan.md"');
  }
  return { filePath, id, title, type, summary, updatedAt, tags, skipDb };
}

try {
  const opts = parseCli(process.argv.slice(2));
  const result = await registerWorkspaceDocument(opts);
  console.log(JSON.stringify({ ok: true, ...result }, null, 2));
} catch (error: any) {
  console.error(`[doc:add] 失败: ${error?.message ?? String(error)}`);
  process.exitCode = 1;
}
