#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '.next',
  '.source',
  'dist',
  '.yihuimind-data',
  'media',
]);
const SKIP_FILES = new Set(['pnpm-lock.yaml', 'tsconfig.tsbuildinfo', 'check-privacy.mjs']);

const TEXT_EXTS = new Set([
  '.ts',
  '.tsx',
  '.js',
  '.mjs',
  '.cjs',
  '.json',
  '.md',
  '.mdx',
  '.yml',
  '.yaml',
  '.css',
  '.svg',
  '.sql',
  '.txt',
  '.example',
  '.csv',
  '.excalidraw',
]);

// Generic open-source hygiene & leak rules (never hardcode personal identifiers in public source).
const RULES = [
  {
    name: 'Personal or non-example email address',
    pattern:
      /\b[A-Za-z0-9._%+-]+@(?!example\.com\b|users\.noreply\.github\.com\b|localhost\b)[A-Za-z0-9.-]+\.(?:com|cn|net|org|io|me|dev)\b/i,
    allowLine: (line) =>
      /access\.example|@acme_studio|@nova_cli|@alex_builds|@phosphor-icons|@modelcontextprotocol|@electric-sql|@ant-design|@base-ui|@excalidraw|@tailwindcss|@biomejs|@types|https?:\/\/|mailto:.*example\.com/i.test(
        line,
      ),
  },
  {
    name: 'Personal machine filesystem path',
    pattern:
      /\/Users\/(?!yourname|alice|demo|example)[A-Za-z0-9._-]+|\/Volumes\/(?!Macintosh|private)[A-Za-z0-9._-]+|C:\\\\Users\\\\/i,
  },
  {
    name: 'Hardcoded secret / token / platform ID prefix',
    pattern:
      /\b(?:sk-[A-Za-z0-9]{24,}|gh[po]_[A-Za-z0-9]{20,}|ou_[a-f0-9]{16,}|cli_[a-f0-9]{12,})\b/,
  },
  {
    name: 'Unreplaced template repository placeholder',
    pattern: /your-org\/[a-z0-9_-]+/i,
  },
  {
    name: 'Legacy YM_ environment variable reference',
    pattern: /\b(?:process\.env\.|env\.)YM_[A-Z0-9_]+/,
  },
];

// Optional git-ignored local blocklist (one regex per line) for maintainer-specific extra checks.
const localBlocklistPath = path.join(ROOT, '.privacy-blocklist.local');
if (fs.existsSync(localBlocklistPath)) {
  const customLines = fs
    .readFileSync(localBlocklistPath, 'utf8')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#'));
  for (const raw of customLines) {
    RULES.push({ name: 'Local custom blocklist', pattern: new RegExp(raw, 'i') });
  }
}

function isTextFile(filePath) {
  const base = path.basename(filePath);
  if (SKIP_FILES.has(base)) return false;
  if (['Dockerfile', 'LICENSE', '.gitignore', '.dockerignore', '.env.example'].includes(base)) {
    return true;
  }
  return TEXT_EXTS.has(path.extname(base).toLowerCase());
}

const findings = [];
let checkedCount = 0;

function scan(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isSymbolicLink()) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP_DIRS.has(entry.name)) scan(full);
      continue;
    }
    if (!isTextFile(full)) continue;
    checkedCount += 1;
    const rel = path.relative(ROOT, full);
    const lines = fs.readFileSync(full, 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      for (const rule of RULES) {
        if (rule.allowLine?.(line)) continue;
        const match = rule.pattern.exec(line);
        if (match) {
          findings.push({
            file: rel,
            line: i + 1,
            rule: rule.name,
            match: match[0],
          });
        }
      }
    }
  }
}

scan(ROOT);

if (findings.length > 0) {
  console.error(`❌ Privacy & cleanliness scan failed with ${findings.length} finding(s):`);
  for (const f of findings) {
    console.error(`  - ${f.file}:${f.line} [${f.rule}] matched "${f.match}"`);
  }
  process.exit(1);
}

console.log(`✅ Privacy & cleanliness scan passed (${checkedCount} files checked, 0 issues)`);
