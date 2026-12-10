#!/usr/bin/env node
/**
 * Prints ready-to-copy MCP configuration snippets with your exact local YihuiMind path
 * for Claude Code, Cursor, Claude Desktop, and OpenAI Codex CLI.
 *
 * Usage:
 *   pnpm mcp:print-config
 */
import fsSync from 'node:fs';
import path from 'node:path';
import { resolveDbConfig } from '../src/lib/platform/config';

const root = process.cwd();
if (typeof process.loadEnvFile === 'function') {
  for (const envName of ['.env.local', '.env']) {
    const envPath = path.join(root, envName);
    if (fsSync.existsSync(envPath)) process.loadEnvFile(envPath);
  }
}

const db = resolveDbConfig();
const envSection = db.mode === 'postgres' ? { DATABASE_URL: db.databaseUrl } : undefined;

const mcpJson = {
  mcpServers: {
    yihuimind: {
      command: 'pnpm',
      args: ['--dir', root, 'mcp:stdio'],
      ...(envSection ? { env: envSection } : {}),
    },
  },
};

console.log('\n🧠 YihuiMind MCP Configuration');
console.log(`   Workspace: ${root}`);
console.log(
  `   Database : ${db.mode === 'local' ? `Local PGlite (${db.dataDir}) — zero extra env needed` : 'PostgreSQL (DATABASE_URL)'}`,
);

console.log('\n1) Claude Code (run in terminal):');
if (db.mode === 'postgres') {
  console.log(
    `   claude mcp add yihuimind -e DATABASE_URL="${db.databaseUrl}" -- pnpm --dir "${root}" mcp:stdio`,
  );
} else {
  console.log(`   claude mcp add yihuimind -- pnpm --dir "${root}" mcp:stdio`);
}

console.log('\n2) Cursor / Claude Desktop / .mcp.json:');
console.log(JSON.stringify(mcpJson, null, 2));

console.log('\n3) OpenAI Codex CLI (~/.codex/config.toml):');
console.log('[mcp_servers.yihuimind]');
console.log('command = "pnpm"');
console.log(`args = ["--dir", ${JSON.stringify(root)}, "mcp:stdio"]`);
if (db.mode === 'postgres') {
  console.log(`[mcp_servers.yihuimind.env]`);
  console.log(`DATABASE_URL = ${JSON.stringify(db.databaseUrl)}`);
}
console.log('');
