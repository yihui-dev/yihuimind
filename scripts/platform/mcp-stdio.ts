#!/usr/bin/env node
import fsSync from 'node:fs';
import path from 'node:path';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { z } from 'zod';
import { closeDb } from '../../src/lib/db';
import { resolveDbConfig } from '../../src/lib/platform/config';
import { registerWorkspaceDocument } from '../../src/lib/platform/doc-registry';
import { findActiveLocalBridge, invokeViaHttp } from '../../src/lib/platform/local-bridge';
import { createMcpServer } from '../../src/lib/platform/mcp';
import { service } from '../../src/lib/platform/service';
import { saveFileToLocalMedia, STANDARD_MEDIA_FOLDERS } from '../../src/lib/storage/local-media';
import { getR2Config, uploadFileToR2 } from '../../src/lib/storage/r2';
import { addTimelineEntry, readTimelineStore } from '../../src/lib/timeline-store';
import { TIMELINE_CATEGORY_VALUES, timelineLinkSchema } from '../../src/lib/timeline-types';

const root = process.cwd();
if (!process.env.YIHUIMIND_SKIP_ENV_FILE && typeof process.loadEnvFile === 'function') {
  for (const envName of ['.env.local', '.env']) {
    const envPath = path.join(root, envName);
    if (fsSync.existsSync(envPath)) process.loadEnvFile(envPath);
  }
}

const endpoint = process.env.YIHUIMIND_API_URL;
const token = process.env.YIHUIMIND_SERVICE_TOKEN;
const useExplicitHttpBridge = Boolean(endpoint && token);
const dbConfig = useExplicitHttpBridge ? null : resolveDbConfig();

const localActor = {
  id: useExplicitHttpBridge ? 'stdio-bridge' : 'stdio-local',
  scopes: ['read', 'projects:write', 'marketing:write', 'metrics:write', 'sync:write'],
};

let localQueue: Promise<unknown> = Promise.resolve();

function runLocalSerialized<T>(fn: () => Promise<T>): Promise<T> {
  const next = localQueue.then(fn, fn);
  localQueue = next.then(
    () => undefined,
    () => undefined,
  );
  return next;
}

let invoke: (action: string, input: Record<string, unknown>) => Promise<unknown>;

if (useExplicitHttpBridge) {
  invoke = (action: string, input: Record<string, unknown>) =>
    invokeViaHttp({ url: endpoint!, token: token! }, action, input);
} else if (dbConfig!.mode === 'postgres') {
  invoke = (action: string, input: Record<string, unknown>) => service(action, input, localActor);
} else {
  // Local PGlite mode: transparently forward to the running local web server if active
  // (avoiding single-process file lock contention), or open PGlite briefly and close after
  // each call so the user can start `pnpm dev` at any time without lock conflicts.
  invoke = (action: string, input: Record<string, unknown>) =>
    runLocalSerialized(async () => {
      const activeBridge = await findActiveLocalBridge(dbConfig!.dataDir);
      if (activeBridge) {
        try {
          return await invokeViaHttp(activeBridge, action, input);
        } catch (err: any) {
          // If the bridge returned a real application error (4xx), propagate it directly;
          // only fall back to direct PGlite if the web server went away mid-call.
          if (err?.status && err.status >= 400 && err.status < 500 && err.status !== 401) {
            throw err;
          }
          const retryBridge = await findActiveLocalBridge(dbConfig!.dataDir);
          if (retryBridge) {
            return await invokeViaHttp(retryBridge, action, input);
          }
        }
      }
      try {
        return await service(action, input, localActor);
      } finally {
        if (!dbConfig!.isMemory) {
          await closeDb().catch(() => {});
        }
      }
    });
}

const server = createMcpServer(localActor, invoke);

server.registerTool(
  'register_document',
  {
    description:
      'Register or update a local content/docs/{project}/... file (syncs documents.json, sidebarItems, index.md and database search index)',
    inputSchema: z.object({
      filePath: z
        .string()
        .min(1)
        .describe('Path relative to workspace root, e.g. content/docs/acme-studio/launch-plan.md'),
      id: z.string().optional(),
      title: z.string().optional(),
      type: z.string().optional(),
      summary: z.string().optional(),
      tags: z.array(z.string()).optional(),
      updatedAt: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  async (input) => {
    try {
      const result = await runLocalSerialized(() => registerWorkspaceDocument(input));
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(result) }],
        structuredContent: result as unknown as Record<string, unknown>,
      };
    } catch (error: any) {
      return {
        isError: true,
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              code: 'REGISTER_DOCUMENT_FAILED',
              error: error?.message ?? 'Failed to register document',
            }),
          },
        ],
      };
    }
  },
);

server.registerTool(
  'list_timeline_entries',
  {
    description:
      'Query personal timeline entries from src/data/timeline/entries.json with optional date, project and category filters',
    inputSchema: z.object({
      date: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
      from: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
      to: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional(),
      project: z.string().optional(),
      category: z.enum(TIMELINE_CATEGORY_VALUES).optional(),
      limit: z.number().int().min(1).max(200).optional(),
    }),
    annotations: { readOnlyHint: true, destructiveHint: false, idempotentHint: true },
  },
  async (input) => {
    try {
      const store = await readTimelineStore();
      let items = [...store.entries].reverse();
      if (input.date) items = items.filter((e) => e.date === input.date);
      if (input.from) items = items.filter((e) => e.date >= input.from!);
      if (input.to) items = items.filter((e) => e.date <= input.to!);
      if (input.project)
        items = items.filter((e) => e.project.toLowerCase() === input.project!.toLowerCase());
      if (input.category) items = items.filter((e) => e.category === input.category);
      const sliced = items.slice(0, input.limit ?? 50);
      const payload = { total: items.length, updatedAt: store.updatedAt, items: sliced };
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(payload) }],
        structuredContent: payload as Record<string, unknown>,
      };
    } catch (error: any) {
      return {
        isError: true,
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              code: 'TIMELINE_READ_FAILED',
              error: error?.message ?? 'Failed to read timeline',
            }),
          },
        ],
      };
    }
  },
);

server.registerTool(
  'add_timeline_entry',
  {
    description:
      'Append or idempotently update an entry in the personal timeline (src/data/timeline/entries.json)',
    inputSchema: z.object({
      id: z.string().min(1).max(120).optional(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      time: z
        .string()
        .regex(/^\d{2}:\d{2}$/)
        .nullable()
        .optional(),
      endTime: z
        .string()
        .regex(/^\d{2}:\d{2}$/)
        .optional(),
      project: z.string().min(1).max(40),
      category: z.enum(TIMELINE_CATEGORY_VALUES).optional(),
      title: z.string().min(1).max(160),
      summary: z.string().max(600).optional(),
      links: z.array(timelineLinkSchema).max(8).optional(),
      tags: z.array(z.string().min(1).max(32)).max(8).optional(),
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  async (input) => {
    try {
      const { entry, store } = await addTimelineEntry(input);
      const payload = { ok: true, entry, totalEntries: store.entries.length };
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(payload) }],
        structuredContent: payload as unknown as Record<string, unknown>,
      };
    } catch (error: any) {
      return {
        isError: true,
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              code: 'TIMELINE_WRITE_FAILED',
              error: error?.message ?? 'Failed to write timeline entry',
            }),
          },
        ],
      };
    }
  },
);

server.registerTool(
  'upload_static_asset',
  {
    description:
      'Store a local video, screenshot, image, or marketing asset in Cloudflare R2 / S3 (when R2_* env vars are configured) or in the Git-ignored local media/<folder>/ directory, returning a serving URL.',
    inputSchema: z.object({
      filePath: z
        .string()
        .min(1)
        .describe('Local file path (absolute or relative to workspace root)'),
      folder: z
        .enum(STANDARD_MEDIA_FOLDERS)
        .optional()
        .describe('Target media bucket folder: videos, screenshots, marketing, or uploads'),
      forceLocal: z
        .boolean()
        .optional()
        .describe('Force saving into local Git-ignored media/ even when R2/S3 is configured'),
    }),
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
  },
  async (input) => {
    try {
      const resolved = path.resolve(root, input.filePath);
      const segments = resolved.split(path.sep);
      if (
        segments.some((s) => s === '.git' || s === '.ssh' || s === '.env' || s.startsWith('.env.'))
      ) {
        throw new Error('Refusing to upload sensitive path');
      }
      const stat = fsSync.statSync(resolved);
      if (!stat.isFile()) {
        throw new Error('Target path is not a regular file');
      }
      const folder = input.folder ?? 'uploads';
      const config = input.forceLocal ? null : getR2Config();
      const payload = config
        ? {
            ok: true,
            storage: 'r2',
            ...(await uploadFileToR2(resolved, { config, folder, skipExisting: true })),
          }
        : { ok: true, ...(await saveFileToLocalMedia(resolved, { folder })) };
      return {
        content: [{ type: 'text' as const, text: JSON.stringify(payload) }],
        structuredContent: payload as Record<string, unknown>,
      };
    } catch (error: any) {
      return {
        isError: true,
        content: [
          {
            type: 'text' as const,
            text: JSON.stringify({
              code: 'UPLOAD_STATIC_ASSET_FAILED',
              error: error?.message ?? 'Failed to upload static asset',
            }),
          },
        ],
      };
    }
  },
);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    void closeDb().finally(() => process.exit(0));
  });
}

await server.connect(new StdioServerTransport());
