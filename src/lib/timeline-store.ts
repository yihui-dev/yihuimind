import { randomUUID } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';

import { getWorkspaceTimezone } from './config';
import {
  type CreateTimelineEntryInput,
  createTimelineEntrySchema,
  type TimelineEntry,
  type TimelineStore,
  timelineStoreSchema,
} from './timeline-types';

export const TIMELINE_DATA_PATH = path.join(process.cwd(), 'src/data/timeline/entries.json');

function formatWorkspaceIsoNow(now = new Date()): string {
  const timeZone = getWorkspaceTimezone();
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZoneName: 'longOffset',
    hour12: false,
  });
  const map: Record<string, string> = {};
  for (const part of fmt.formatToParts(now)) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  const hour = map.hour === '24' ? '00' : map.hour;
  const rawOffset = (map.timeZoneName ?? 'GMT').replace(/^GMT/, '');
  const offset = /^[+-]\d{2}:\d{2}$/.test(rawOffset) ? rawOffset : 'Z';
  return `${map.year}-${map.month}-${map.day}T${hour}:${map.minute}:${map.second}${offset}`;
}

function emptyStore(): TimelineStore {
  return {
    version: 1,
    updatedAt: formatWorkspaceIsoNow(),
    entries: [],
  };
}

export async function readTimelineStore(): Promise<TimelineStore> {
  try {
    const raw = await fs.readFile(TIMELINE_DATA_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    return timelineStoreSchema.parse(parsed);
  } catch (error) {
    if ((error as NodeJS.ErrnoException)?.code === 'ENOENT') {
      return emptyStore();
    }
    throw error;
  }
}

async function writeTimelineStore(store: TimelineStore): Promise<void> {
  const dir = path.dirname(TIMELINE_DATA_PATH);
  await fs.mkdir(dir, { recursive: true });
  const tmpPath = `${TIMELINE_DATA_PATH}.${process.pid}.${randomUUID().slice(0, 8)}.tmp`;
  await fs.writeFile(tmpPath, `${JSON.stringify(store, null, 2)}\n`, 'utf8');
  await fs.rename(tmpPath, TIMELINE_DATA_PATH);
}

function sortStoreEntries(entries: TimelineEntry[]): TimelineEntry[] {
  return [...entries].sort((a, b) => {
    if (a.date !== b.date) return a.date.localeCompare(b.date);
    if (a.time === null && b.time !== null) return -1;
    if (a.time !== null && b.time === null) return 1;
    if (a.time !== b.time) return (a.time ?? '').localeCompare(b.time ?? '');
    return a.createdAt.localeCompare(b.createdAt);
  });
}

export async function addTimelineEntry(
  input: CreateTimelineEntryInput,
): Promise<{ entry: TimelineEntry; store: TimelineStore }> {
  const parsed = createTimelineEntrySchema.parse(input);
  const store = await readTimelineStore();
  const nowIso = formatWorkspaceIsoNow();
  const compactDate = parsed.date.replace(/-/g, '');
  const compactTime = parsed.time ? parsed.time.replace(':', '') : 'allday';
  const generatedId = `tl-${compactDate}-${compactTime}-${randomUUID().slice(0, 6)}`;
  const id = parsed.id ?? generatedId;

  const entry: TimelineEntry = {
    id,
    date: parsed.date,
    time: parsed.time,
    ...(parsed.endTime ? { endTime: parsed.endTime } : {}),
    project: parsed.project,
    category: parsed.category,
    title: parsed.title,
    ...(parsed.summary ? { summary: parsed.summary } : {}),
    links: parsed.links ?? [],
    tags: parsed.tags ?? [],
    createdAt: nowIso,
  };

  const nextStore: TimelineStore = {
    version: store.version,
    updatedAt: nowIso,
    entries: sortStoreEntries([...store.entries.filter((item) => item.id !== id), entry]),
  };

  await writeTimelineStore(nextStore);
  return { entry, store: nextStore };
}

export async function deleteTimelineEntry(
  id: string,
): Promise<{ deleted: boolean; store: TimelineStore }> {
  const cleanId = id.trim();
  const store = await readTimelineStore();
  const nextEntries = store.entries.filter((item) => item.id !== cleanId);
  const deleted = nextEntries.length !== store.entries.length;
  if (!deleted) {
    return { deleted: false, store };
  }

  const nextStore: TimelineStore = {
    version: store.version,
    updatedAt: formatWorkspaceIsoNow(),
    entries: nextEntries,
  };

  await writeTimelineStore(nextStore);
  return { deleted: true, store: nextStore };
}
