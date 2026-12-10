import { z } from 'zod';

import { getWorkspaceTimezone, yihuimindConfig } from '@/lib/config';
import {
  readInboxSnapshot,
  updateDraftReview,
  updateOptimizationDecision,
  updateSignalTriage,
} from '@/lib/inbox-store';
import { getShanghaiTodayStr } from '@/lib/mainline-board';
import { AuthError, authenticate, checkBrowserOrigin, type Actor } from '@/lib/platform/auth';
import { errorResponse } from '@/lib/platform/http';
import { service } from '@/lib/platform/service';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function assertWriteScope(actor: Actor) {
  const canWrite = actor.scopes.some(
    (scope) => scope.endsWith(':write') || scope === 'local:adapter',
  );
  if (!canWrite) {
    throw new AuthError(403, 'FORBIDDEN', '当前会话没有拍板修改权限');
  }
}

const payloadSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('signal'),
    id: z.string().min(1).max(120),
    status: z.enum(['pending', 'replied', 'ignored']),
  }),
  z.object({
    kind: z.literal('action'),
    actionId: z.string().min(1).max(160),
    decision: z.enum(['approved', 'skipped', 'pending']),
    addToBoard: z.boolean().optional(),
  }),
  z.object({
    kind: z.literal('draft'),
    draftId: z.string().min(1).max(200),
    decision: z.enum(['approved', 'skipped', 'pending']),
    addToSchedule: z.boolean().optional(),
  }),
]);

export async function GET(request: Request) {
  try {
    await authenticate(request);
    const snapshot = await readInboxSnapshot();
    return Response.json(snapshot, {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    return errorResponse(error);
  }
}

export async function POST(request: Request) {
  try {
    checkBrowserOrigin(request);
    const actor = await authenticate(request);
    assertWriteScope(actor);

    const parsed = payloadSchema.parse(await request.json());
    if (parsed.kind === 'signal') {
      const snapshot = await updateSignalTriage(parsed.id, parsed.status);
      return Response.json({ ok: true, snapshot }, { headers: { 'Cache-Control': 'no-store' } });
    }

    if (parsed.kind === 'draft') {
      const { draft, snapshot } = await updateDraftReview(parsed.draftId, parsed.decision);
      let scheduledCreated = false;

      if (parsed.decision === 'approved' && parsed.addToSchedule) {
        const postId = `draft-${draft.draftId.slice(0, 150)}`;
        const matchedProject = yihuimindConfig.dashboard.projects.find(
          (p) =>
            `${draft.title} ${draft.account}`.toLowerCase().includes(p.key.toLowerCase()) ||
            `${draft.title} ${draft.account}`.toLowerCase().includes(p.label.toLowerCase()),
        );
        const projectId = matchedProject?.key ?? yihuimindConfig.marketing.defaultProjectId;
        const scheduledAt =
          /^\d{4}-\d{2}-\d{2}$/.test(draft.date) && /^\d{2}:\d{2}$/.test(draft.time)
            ? `${draft.date}T${draft.time}:00+08:00`
            : null;
        const platforms = draft.platforms.length > 0 ? draft.platforms : ['Instagram'];

        try {
          await service(
            'create_marketing_post',
            {
              id: postId,
              projectId,
              title: draft.title || draft.zhTitle || draft.draftId,
              body: draft.bodyContent,
              commentContent: draft.commentContent ?? '',
              language: draft.language,
              status: 'approved',
              assetUrls: draft.assetUrl.startsWith('https://') ? [draft.assetUrl] : [],
              metadata: {
                sourceDraftId: draft.draftId,
                account: draft.account,
                contentType: draft.contentType ?? '',
                notes: draft.notes ?? '',
                zhTranslation:
                  draft.zhTitle || draft.zhBody
                    ? { title: draft.zhTitle ?? '', bodyContent: draft.zhBody ?? '' }
                    : undefined,
              },
              deliveries: platforms.map((platform, idx) => {
                const isBio = /instagram|tiktok/i.test(platform);
                return {
                  id: `draft-${draft.draftId.slice(0, 130)}:${idx}`,
                  platform,
                  account: draft.account,
                  language: draft.language,
                  scheduledAt,
                  timezone: getWorkspaceTimezone(),
                  status: 'approved',
                  linkMode: isBio ? 'bio' : 'comment',
                  commentContent: isBio ? '' : (draft.commentContent ?? ''),
                };
              }),
              expectedVersion: 0,
              idempotencyKey: `inbox-draft-schedule-${draft.draftId}`,
            },
            actor,
          );
          scheduledCreated = true;
        } catch (err: any) {
          if (err?.code !== 'already_exists') throw err;
        }
      }

      return Response.json(
        { ok: true, snapshot, scheduledCreated },
        { headers: { 'Cache-Control': 'no-store' } },
      );
    }

    const { action, snapshot } = await updateOptimizationDecision(parsed.actionId, parsed.decision);

    let boardTaskCreated = false;
    if (parsed.decision === 'approved' && parsed.addToBoard) {
      const cleanTitle = action.title.replace(/\s+/g, ' ').trim().slice(0, 120);
      const taskTitle = cleanTitle.startsWith('【')
        ? cleanTitle
        : `【${action.product}】${cleanTitle}`;
      try {
        await service(
          'create_mainline_task',
          {
            id: `inbox-${action.actionId}`,
            taskDate: getShanghaiTodayStr(),
            title: taskTitle,
            expectedVersion: 0,
            idempotencyKey: `inbox-add-board-${action.actionId}`,
          },
          actor,
        );
        boardTaskCreated = true;
      } catch (err: any) {
        if (err?.code !== 'already_exists') throw err;
      }
    }

    return Response.json(
      { ok: true, snapshot, boardTaskCreated },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch (error) {
    return errorResponse(error);
  }
}
