#!/usr/bin/env node
/**
 * Append a timeline entry to YihuiMind (src/data/timeline/entries.json).
 *
 * Example:
 *   node scripts/timeline-add.mjs \
 *     --date 2026-12-09 \
 *     --time 21:35 \
 *     --project "Acme Studio" \
 *     --category release \
 *     --title "Shipped Acme Studio v2.4 token diffing" \
 *     --summary "Completed visual diff engine and published release notes." \
 *     --link "Release Notes|https://acme.example.com/changelog"
 */

import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const DATA_PATH = path.resolve(__dirname, '../src/data/timeline/entries.json');
const VALID_CATEGORIES = new Set([
  'release',
  'dev',
  'marketing',
  'content',
  'ops',
  'idea',
  'milestone',
]);

function shanghaiParts(now = new Date()) {
  const tz = process.env.YIHUIMIND_TIMEZONE || 'Asia/Shanghai';
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const map = {};
  for (const p of fmt.formatToParts(now)) {
    if (p.type !== 'literal') map[p.type] = p.value;
  }
  if (map.hour === '24') map.hour = '00';
  return map;
}

function parseArgs(argv) {
  const args = { links: [], tags: [], dryRun: false };
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--dry-run') {
      args.dryRun = true;
      continue;
    }
    if (token === '--help' || token === '-h') {
      args.help = true;
      continue;
    }
    const next = argv[i + 1];
    if (!token.startsWith('--') || next === undefined) {
      throw new Error(`无法解析参数: ${token}`);
    }
    i += 1;
    switch (token) {
      case '--id':
        args.id = next.trim();
        break;
      case '--date':
        args.date = next.trim();
        break;
      case '--time':
        args.time = next.trim();
        break;
      case '--end-time':
        args.endTime = next.trim();
        break;
      case '--project':
        args.project = next.trim();
        break;
      case '--category':
        args.category = next.trim();
        break;
      case '--title':
        args.title = next.trim();
        break;
      case '--summary':
        args.summary = next.trim();
        break;
      case '--link': {
        const sepIdx = next.indexOf('|');
        if (sepIdx <= 0) {
          throw new Error(`--link 格式应为 "标签|URL"，收到: ${next}`);
        }
        const label = next.slice(0, sepIdx).trim();
        const url = next.slice(sepIdx + 1).trim();
        new URL(url);
        args.links.push({ label, url });
        break;
      }
      case '--tag':
        if (next.trim()) args.tags.push(next.trim());
        break;
      default:
        throw new Error(`未知参数: ${token}`);
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(
      '用法: node scripts/timeline-add.mjs --project <项目> --title <标题> [--date YYYY-MM-DD] [--time HH:mm|allday] [--end-time HH:mm] [--category release|dev|marketing|content|ops|idea|milestone] [--summary <说明>] [--link "标签|URL"] [--tag <标签>] [--dry-run]',
    );
    return;
  }

  const now = shanghaiParts();
  const date = args.date || `${now.year}-${now.month}-${now.day}`;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error(`日期格式需为 YYYY-MM-DD: ${date}`);
  }

  let time =
    args.time === undefined
      ? `${now.hour}:${now.minute}`
      : args.time === 'allday' || args.time === ''
        ? null
        : args.time;
  if (time !== null && !/^\d{2}:\d{2}$/.test(time)) {
    throw new Error(`时间格式需为 HH:mm 或 allday: ${time}`);
  }

  if (args.endTime && !/^\d{2}:\d{2}$/.test(args.endTime)) {
    throw new Error(`结束时间格式需为 HH:mm: ${args.endTime}`);
  }

  const project = args.project;
  const title = args.title;
  if (!project) throw new Error('缺少 --project');
  if (!title) throw new Error('缺少 --title');

  const category = args.category || 'milestone';
  if (!VALID_CATEGORIES.has(category)) {
    throw new Error(`--category 必须是 ${Array.from(VALID_CATEGORIES).join(', ')} 之一`);
  }

  const nowIso = `${now.year}-${now.month}-${now.day}T${now.hour}:${now.minute}:${now.second}+08:00`;
  const compactDate = date.replace(/-/g, '');
  const compactTime = time ? time.replace(':', '') : 'allday';
  const id = args.id || `tl-${compactDate}-${compactTime}-${crypto.randomUUID().slice(0, 6)}`;

  const entry = {
    id,
    date,
    time,
    ...(args.endTime ? { endTime: args.endTime } : {}),
    project,
    category,
    title,
    ...(args.summary ? { summary: args.summary } : {}),
    links: args.links,
    tags: args.tags,
    createdAt: nowIso,
  };

  if (args.dryRun) {
    console.log(JSON.stringify(entry, null, 2));
    return;
  }

  let store = { version: 1, updatedAt: nowIso, entries: [] };
  try {
    store = JSON.parse(await fs.readFile(DATA_PATH, 'utf8'));
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }

  const entries = [...store.entries.filter((item) => item.id !== id), entry].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.time === null && b.time !== null) return -1;
    if (a.time !== null && b.time === null) return 1;
    if (a.time !== b.time) return (a.time ?? '').localeCompare(b.time ?? '');
    return a.createdAt.localeCompare(b.createdAt);
  });

  const nextStore = {
    version: store.version || 1,
    updatedAt: nowIso,
    entries,
  };

  const tmpPath = `${DATA_PATH}.${process.pid}.tmp`;
  await fs.writeFile(tmpPath, `${JSON.stringify(nextStore, null, 2)}\n`, 'utf8');
  await fs.rename(tmpPath, DATA_PATH);
  console.log(`已写入时间线记录: ${entry.id} (${entry.date} ${entry.time ?? '全天'})`);
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});
