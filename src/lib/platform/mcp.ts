import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import type { Actor } from './auth';
import { service } from './service';
const id = z.string().min(1).max(200);
const version = z.number().int().positive();
const key = z.string().min(1).max(200);
const pagination = {
  page: z.number().int().positive().optional(),
  pageSize: z.number().int().min(1).max(100).optional(),
};
const filter = { ...pagination, projectId: id.optional(), query: z.string().max(500).optional() };
const delivery = z.object({
  id: id.optional(),
  expectedVersion: version.optional(),
  platform: id,
  account: z.string().optional(),
  language: z.string().optional(),
  scheduledAt: z.string().nullable().optional(),
  timezone: z.string().optional(),
  status: z
    .enum(['draft', 'pending_review', 'approved', 'scheduled', 'published', 'cancelled', 'failed'])
    .optional(),
  nativeScheduled: z.boolean().optional(),
  linkMode: z.enum(['bio', 'comment', 'none']).optional(),
  commentContent: z.string().optional(),
  publishedUrl: z.string().optional(),
});
const postFields = {
  projectId: id.optional(),
  title: z.string().max(1000).optional(),
  body: z.string().max(100000).optional(),
  commentContent: z.string().optional(),
  status: z
    .enum(['draft', 'pending_review', 'approved', 'scheduled', 'published', 'cancelled', 'failed'])
    .optional(),
  language: z.string().optional(),
  assetUrls: z.array(z.string()).optional(),
  deliveries: z.array(delivery).max(30).optional(),
};
export const toolDefinitions = {
  list_projects: {
    scope: 'read',
    description: '查询项目，保留原ID和站内入口',
    schema: z.object({ ...filter, archived: z.boolean().optional() }),
  },
  get_project: { scope: 'read', description: '读取单个项目及版本', schema: z.object({ id }) },
  update_project: {
    scope: 'projects:write',
    description: '按版本更新项目元数据，可先预览',
    schema: z.object({
      id,
      expectedVersion: version,
      idempotencyKey: key,
      preview: z.boolean().optional(),
      title: z.string().optional(),
      description: z.string().optional(),
    }),
  },
  set_project_archived: {
    scope: 'projects:write',
    description: '按版本归档或恢复项目，不删除正文',
    schema: z.object({
      id,
      archived: z.boolean(),
      expectedVersion: version,
      idempotencyKey: key,
      preview: z.boolean().optional(),
    }),
  },
  list_marketing_posts: {
    scope: 'read',
    description: '查询主题与逐平台投放；已定时和已发布分开',
    schema: z.object({
      ...filter,
      status: z.string().optional(),
      from: z.string().optional(),
      to: z.string().optional(),
    }),
  },
  get_marketing_post: {
    scope: 'read',
    description: '读取营销正文、投放、版本与同步状态',
    schema: z.object({ id }),
  },
  create_marketing_post: {
    scope: 'marketing:write',
    description: '创建内部营销草稿，不对外发布',
    schema: z.object({
      ...postFields,
      id: id.optional(),
      projectId: id,
      title: z.string().min(1),
      expectedVersion: z.literal(0),
      idempotencyKey: key,
      preview: z.boolean().optional(),
    }),
  },
  update_marketing_post: {
    scope: 'marketing:write',
    description: '按版本编辑内容，批准后改正文须重新审核',
    schema: z.object({
      ...postFields,
      id,
      expectedVersion: version,
      idempotencyKey: key,
      preview: z.boolean().optional(),
    }),
  },
  reschedule_marketing_posts: {
    scope: 'marketing:write',
    description: '批量改期preview/apply或undo。原生平台定时另标待同步',
    schema: z.object({
      items: z
        .array(z.object({ id, expectedVersion: version }))
        .max(100)
        .optional(),
      shiftDays: z.number().int().min(-366).max(366).optional(),
      date: z.string().optional(),
      preview: z.boolean().optional(),
      operation: z.enum(['reschedule', 'undo']).optional(),
      operationId: z.string().uuid().optional(),
      idempotencyKey: key,
    }),
  },
  query_metrics: {
    scope: 'read',
    description: '查询标准化指标，保留null、来源与来源时区',
    schema: z.object({
      ...filter,
      source: z.string().optional(),
      metric: z.string().optional(),
      from: z.string().optional(),
      to: z.string().optional(),
    }),
  },
  search_documents: {
    scope: 'read',
    description: '中文与英文增量索引搜索',
    schema: z.object({ ...filter, query: z.string().min(1).max(500) }),
  },
  record_published_action: {
    scope: 'marketing:write',
    description:
      '凭核验证据登记发布；expectedVersion=0新建，正版本仅重新确认同一已验证动作及投放，不新增动作',
    schema: z.object({
      id: id.optional(),
      projectId: id,
      deliveryId: id.optional(),
      title: z.string(),
      channel: z.string(),
      date: z.string(),
      expectedVersion: z.number().int().nonnegative(),
      expectedDeliveryVersion: version.optional(),
      timezone: z.string().optional(),
      publishedUrl: z.string().url(),
      evidence: z.record(z.string(), z.unknown()),
      idempotencyKey: key,
      preview: z.boolean().optional(),
    }),
  },
  get_sync_status: {
    scope: 'read',
    description: '查看同步队列、失败与字段冲突',
    schema: z.object({ ...pagination, entityId: id.optional() }),
  },
  reconcile_sync: {
    scope: 'sync:write',
    description: '预览差异、重试失败或显式解决字段冲突',
    schema: z.object({
      preview: z.boolean().optional(),
      provider: z.enum(['markdown', 'external']).optional(),
      entityId: id.optional(),
      idempotencyKey: key.optional(),
      retry: z.boolean().optional(),
      conflictId: z.string().uuid().optional(),
      expectedVersion: version.optional(),
      resolution: z.enum(['local', 'external']).optional(),
    }),
  },
  list_mainline_tasks: {
    scope: 'read',
    description: '查询主线看板任务，支持按周、日期范围、状态、项目标签与工作/个人归属筛选',
    schema: z.object({
      week: z.string().optional(),
      from: z.string().optional(),
      to: z.string().optional(),
      date: z.string().optional(),
      status: z.enum(['todo', 'in_progress', 'done']).optional(),
      projectTag: z.string().optional(),
      scope: z.enum(['company', 'personal']).optional(),
      includeDeleted: z.boolean().optional(),
    }),
  },
  create_mainline_task: {
    scope: 'projects:write',
    description: '在主线看板创建任务，自动提取【项目标签】与推断 company/personal 归属',
    schema: z.object({
      id: id.optional(),
      taskDate: z.string().min(10).max(10),
      title: z.string().min(1).max(500),
      projectTag: z.string().max(100).optional(),
      scope: z.enum(['company', 'personal']).optional(),
      status: z.enum(['todo', 'in_progress', 'done']).optional(),
      sortOrder: z.number().int().optional(),
      expectedVersion: z.literal(0),
      idempotencyKey: key,
      preview: z.boolean().optional(),
    }),
  },
  update_mainline_task: {
    scope: 'projects:write',
    description: '按版本更新主线看板任务（切状态、改标题、换日期、调整归属或排序）',
    schema: z.object({
      id,
      taskDate: z.string().min(10).max(10).optional(),
      title: z.string().min(1).max(500).optional(),
      projectTag: z.string().max(100).optional(),
      scope: z.enum(['company', 'personal']).optional(),
      status: z.enum(['todo', 'in_progress', 'done']).optional(),
      sortOrder: z.number().int().optional(),
      expectedVersion: version,
      idempotencyKey: key,
      preview: z.boolean().optional(),
    }),
  },
  delete_mainline_task: {
    scope: 'projects:write',
    description: '按版本软删除主线看板任务',
    schema: z.object({
      id,
      expectedVersion: version,
      idempotencyKey: key,
      preview: z.boolean().optional(),
    }),
  },
} as const;
export type ToolName = keyof typeof toolDefinitions;
export function createMcpServer(
  actor: Actor,
  invoke: (action: string, input: Record<string, unknown>) => Promise<unknown> = (action, input) =>
    service(action, input, actor),
) {
  const server = new McpServer(
    { name: 'yihuimind', version: '1.0.0' },
    { maxToolInputElements: 10000 },
  );
  for (const [name, definition] of Object.entries(toolDefinitions)) {
    if (!actor.scopes.includes(definition.scope)) continue;
    server.registerTool(
      name,
      {
        description: definition.description,
        inputSchema: definition.schema,
        annotations: {
          readOnlyHint: definition.scope === 'read',
          destructiveHint: false,
          idempotentHint: true,
        },
      },
      async (input: Record<string, unknown>) => {
        try {
          const args = input as Record<string, unknown>;
          const action =
            name === 'reschedule_marketing_posts' && args.operation === 'undo'
              ? 'undo_marketing_reschedule'
              : name;
          const result = await invoke(action, args);
          return {
            content: [{ type: 'text' as const, text: JSON.stringify(result) }],
            structuredContent: result as Record<string, unknown>,
          };
        } catch (error) {
          const e = error as {
            code?: string;
            status?: number;
            message?: string;
            details?: unknown;
          };
          return {
            isError: true,
            content: [
              {
                type: 'text' as const,
                text: JSON.stringify({
                  code: e.code ?? 'INTERNAL_ERROR',
                  error: e.status && e.status < 500 ? e.message : '操作失败，请重试',
                  details: e.details,
                }),
              },
            ],
          };
        }
      },
    );
  }
  return server;
}
