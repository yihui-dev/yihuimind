'use client';

import {
  ArrowSquareOutIcon,
  CheckCircleIcon,
  CheckIcon,
  CopySimpleIcon,
  LightningIcon,
  ProhibitIcon,
  SparkleIcon,
  TrayIcon,
  VideoCameraIcon,
} from '@phosphor-icons/react';
import Link from 'next/link';
import { useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Tabs, TabsList, TabsTab } from '@/components/ui/tabs';
import { usePick } from '@/components/locale-provider';
import { formatChineseDate, formatChineseDateTime } from '@/lib/date-format';
import type { InboxSnapshot } from '@/lib/inbox-store';

type InboxTab = 'signals' | 'actions' | 'drafts' | 'threads';

export function InboxWorkspace({
  initialSnapshot,
  initialTab = 'signals',
}: {
  initialSnapshot: InboxSnapshot;
  initialTab?: InboxTab;
}) {
  const t = usePick();
  const [snapshot, setSnapshot] = useState<InboxSnapshot>(initialSnapshot);
  const [tab, setTab] = useState<InboxTab>(initialTab);
  const [showHandled, setShowHandled] = useState(false);
  const [showP1Hooks, setShowP1Hooks] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  function flashToast(msg: string) {
    setToastMsg(msg);
    window.setTimeout(() => {
      setToastMsg((cur) => (cur === msg ? null : cur));
    }, 2400);
  }

  async function copyDraft(id: string, text: string, label = '回复文案已复制，可直接去原帖粘贴') {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      flashToast(label);
      window.setTimeout(() => {
        setCopiedId((cur) => (cur === id ? null : cur));
      }, 2000);
    } catch {
      flashToast('复制失败，请手动选中复制');
    }
  }

  async function handleSignalTriage(id: string, status: 'pending' | 'replied' | 'ignored') {
    setBusyId(id);
    try {
      const res = await fetch('/api/inbox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'signal', id, status }),
      });
      const data = await res.json();
      if (res.ok && data.snapshot) {
        setSnapshot(data.snapshot);
        flashToast(
          status === 'replied'
            ? '已标记处理完成'
            : status === 'ignored'
              ? '已忽略该信号'
              : '已放回待处理',
        );
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleActionDecision(
    actionId: string,
    decision: 'approved' | 'skipped' | 'pending',
    addToBoard = false,
  ) {
    setBusyId(actionId);
    try {
      const res = await fetch('/api/inbox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'action', actionId, decision, addToBoard }),
      });
      const data = await res.json();
      if (res.ok && data.snapshot) {
        setSnapshot(data.snapshot);
        if (decision === 'approved' && addToBoard) {
          flashToast(
            data.boardTaskCreated ? '已拍板并加入今日主线待办' : '已拍板（主线看板已存在该项）',
          );
        } else {
          flashToast(
            decision === 'approved'
              ? '已拍板通过'
              : decision === 'skipped'
                ? '已暂缓跳过'
                : '已恢复待拍板',
          );
        }
      }
    } finally {
      setBusyId(null);
    }
  }

  async function handleDraftReview(
    draftId: string,
    decision: 'approved' | 'skipped' | 'pending',
    addToSchedule = false,
  ) {
    setBusyId(draftId);
    try {
      const res = await fetch('/api/inbox', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kind: 'draft', draftId, decision, addToSchedule }),
      });
      const data = await res.json();
      if (res.ok && data.snapshot) {
        setSnapshot(data.snapshot);
        if (decision === 'approved' && addToSchedule) {
          flashToast(
            data.scheduledCreated
              ? '已审片通过并排入营销看板（不自动外发）'
              : '已审片通过（营销看板中已存在该排期）',
          );
        } else {
          flashToast(
            decision === 'approved'
              ? '已标记审片通过'
              : decision === 'skipped'
                ? '已跳过该视频草稿'
                : '已放回待审片',
          );
        }
      }
    } finally {
      setBusyId(null);
    }
  }

  const allSignals = showP1Hooks
    ? [...snapshot.p0Signals, ...snapshot.p1Signals]
    : snapshot.p0Signals;
  const visibleSignals = showHandled
    ? allSignals
    : allSignals.filter((s) => s.triageStatus === 'pending');

  const visibleActions = showHandled
    ? snapshot.actions
    : snapshot.actions.filter((a) => a.humanStatus === '待拍板');

  const visibleDrafts = showHandled
    ? snapshot.drafts
    : snapshot.drafts.filter((d) => d.reviewStatus === 'pending');

  return (
    <div className="flex flex-col gap-4">
      {/* Top Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-border/70 border-b pb-3.5">
        <div className="flex flex-wrap items-center gap-2.5">
          <Tabs
            value={tab}
            onValueChange={(val) => {
              if (val === 'signals' || val === 'actions' || val === 'drafts' || val === 'threads') {
                setTab(val);
              }
            }}
          >
            <TabsList>
              <TabsTab value="signals">
                {t('P0 社媒信号', 'P0 Signals')} ({snapshot.counts.pendingP0})
              </TabsTab>
              <TabsTab value="actions">
                {t('待拍板动作', 'Proposals')} ({snapshot.counts.pendingActions})
              </TabsTab>
              <TabsTab value="drafts">
                {t('内容草稿', 'Drafts')} ({snapshot.counts.pendingDrafts})
              </TabsTab>
              <TabsTab value="threads">
                {t('进行中线程', 'Active Agents')} ({snapshot.counts.activeThreads})
              </TabsTab>
            </TabsList>
          </Tabs>

          {tab === 'signals' ? (
            <Button
              size="sm"
              variant={showP1Hooks ? 'secondary' : 'outline'}
              onClick={() => setShowP1Hooks((v) => !v)}
            >
              <SparkleIcon size={14} weight={showP1Hooks ? 'fill' : 'regular'} />
              {showP1Hooks
                ? t('已含 P1 选题信号', 'Showing P1 signals')
                : t('加看今日 P1 灵感', 'Include P1 signals')}
            </Button>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          {toastMsg ? (
            <span className="rounded-md bg-foreground px-2.5 py-1 font-medium text-[12px] text-background">
              {toastMsg}
            </span>
          ) : snapshot.syncedAt ? (
            <span className="text-[12px] text-muted-foreground">
              {t('同步于', 'Synced')} {formatChineseDateTime(snapshot.syncedAt)}
            </span>
          ) : null}

          {tab !== 'threads' ? (
            <Button
              size="sm"
              variant={showHandled ? 'secondary' : 'ghost'}
              onClick={() => setShowHandled((v) => !v)}
            >
              {showHandled ? t('隐藏已处理', 'Hide handled') : t('显示已处理', 'Show handled')}
            </Button>
          ) : null}
        </div>
      </div>

      {/* Tab 1: P0 / P1 Signals */}
      {tab === 'signals' ? (
        visibleSignals.length === 0 ? (
          <Empty className="my-8">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <CheckCircleIcon size={22} weight="duotone" />
              </EmptyMedia>
              <EmptyTitle>{t('当前没有待处理的 P0 信号', 'No pending P0 signals')}</EmptyTitle>
              <EmptyDescription>
                {t(
                  '所有高潜互动贴都已经批完啦，点「加看今日 P1 灵感」或「显示已处理」可查看历史记录。',
                  'All high-priority signals are triaged. Toggle P1 signals or handled items to review history.',
                )}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {visibleSignals.map((sig) => {
              const isPending = sig.triageStatus === 'pending';
              const isCopied = copiedId === sig.id;
              const isBusy = busyId === sig.id;

              return (
                <Card
                  key={`${sig.priority}-${sig.id}`}
                  className={`flex flex-col justify-between gap-3 rounded-xl p-4 transition-colors ${
                    isPending ? 'border-border' : 'border-border/50 bg-muted/35 opacity-75'
                  }`}
                >
                  <div className="flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="inline-block h-2 w-2 rounded-full"
                          style={{
                            backgroundColor:
                              sig.priority === 'P0' ? 'var(--ym-blue)' : 'var(--ym-green)',
                          }}
                        />
                        <Badge size="sm" variant={sig.priority === 'P0' ? 'default' : 'secondary'}>
                          {sig.priority === 'P0' ? 'P0 待回复' : 'P1 选题信号'}
                        </Badge>
                        <Badge size="sm" variant="outline">
                          {sig.product}
                        </Badge>
                        <span className="font-mono text-[12px] text-muted-foreground">
                          {sig.author}
                        </span>
                      </div>

                      <div className="flex items-center gap-2 text-[12px] text-muted-foreground">
                        <span>{formatChineseDate(sig.postedAt)}</span>
                        {sig.postUrl ? (
                          <a
                            href={sig.postUrl}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-medium text-foreground underline-offset-4 hover:underline"
                          >
                            看原帖
                            <ArrowSquareOutIcon size={13} weight="bold" />
                          </a>
                        ) : null}
                      </div>
                    </div>

                    <p className="font-semibold text-[14.5px] text-foreground leading-[1.48]">
                      {sig.summary}
                    </p>

                    {sig.draftReply ? (
                      <div className="flex flex-col gap-2 rounded-lg border border-border/70 bg-[var(--ym-card)] p-3">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-medium text-[11.5px] text-muted-foreground">
                            拟好回复草稿（不自动外发）
                          </span>
                          <Button
                            size="xs"
                            variant={isCopied ? 'default' : 'outline'}
                            onClick={() => void copyDraft(sig.id, sig.draftReply!)}
                          >
                            {isCopied ? (
                              <>
                                <CheckIcon size={12} weight="bold" />
                                已复制
                              </>
                            ) : (
                              <>
                                <CopySimpleIcon size={12} weight="bold" />
                                复制回复
                              </>
                            )}
                          </Button>
                        </div>
                        <p className="text-[13.5px] text-foreground/90 leading-[1.5]">
                          {sig.draftReply}
                        </p>
                      </div>
                    ) : sig.ideaForUs ? (
                      <p className="rounded-lg bg-[var(--ym-card)] px-3 py-2 text-[12.5px] text-muted-foreground">
                        {sig.ideaForUs}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex items-center justify-between gap-2 border-border/60 border-t pt-2.5">
                    <span className="text-[12px] text-muted-foreground">
                      {sig.views != null ? `${sig.views} 浏览` : '待人工把关'}
                      {sig.triageStatus === 'replied'
                        ? ' · 已处理'
                        : sig.triageStatus === 'ignored'
                          ? ' · 已忽略'
                          : ''}
                    </span>

                    <div className="flex items-center gap-1.5">
                      {isPending ? (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={isBusy}
                            onClick={() => void handleSignalTriage(sig.id, 'ignored')}
                          >
                            <ProhibitIcon size={14} />
                            忽略
                          </Button>
                          <Button
                            size="sm"
                            variant="default"
                            disabled={isBusy}
                            onClick={() => void handleSignalTriage(sig.id, 'replied')}
                          >
                            <CheckIcon size={14} weight="bold" />
                            标为已处理
                          </Button>
                        </>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => void handleSignalTriage(sig.id, 'pending')}
                        >
                          恢复待办
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : null}

      {/* Tab 2: Optimization Actions */}
      {tab === 'actions' ? (
        visibleActions.length === 0 ? (
          <Empty className="my-8">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <TrayIcon size={22} weight="duotone" />
              </EmptyMedia>
              <EmptyTitle>待拍板动作已全部清空</EmptyTitle>
              <EmptyDescription>
                点右上角「显示已处理」可随时查看或撤回已拍板记录。
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {visibleActions.map((act) => {
              const isPending = act.humanStatus === '待拍板';
              const isBusy = busyId === act.actionId;

              return (
                <Card
                  key={act.actionId}
                  className={`flex flex-col justify-between gap-3 rounded-xl p-4 ${
                    isPending ? 'border-border' : 'border-border/50 bg-muted/35 opacity-75'
                  }`}
                >
                  <div className="flex flex-col gap-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-1.5">
                        <span
                          className="inline-block h-2 w-2 rounded-full"
                          style={{
                            backgroundColor: act.priority.includes('P0')
                              ? 'var(--ym-blue)'
                              : 'var(--ym-green)',
                          }}
                        />
                        <Badge size="sm" variant="secondary">
                          {act.priority}
                        </Badge>
                        <Badge size="sm" variant="outline">
                          {act.product} · {act.category}
                        </Badge>
                      </div>
                      <span className="text-[12px] text-muted-foreground">{act.humanStatus}</span>
                    </div>

                    <strong className="font-semibold text-[15px] text-foreground leading-[1.42]">
                      {act.title}
                    </strong>

                    {act.evidence ? (
                      <p className="rounded-lg bg-[var(--ym-card)] px-3 py-2 text-[12.5px] text-foreground/85">
                        数据依据：{act.evidence}
                      </p>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-1.5 border-border/60 border-t pt-2.5">
                    {isPending ? (
                      <>
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={isBusy}
                          onClick={() => void handleActionDecision(act.actionId, 'skipped', false)}
                        >
                          暂缓
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => void handleActionDecision(act.actionId, 'approved', false)}
                        >
                          <CheckIcon size={14} weight="bold" />
                          仅拍板
                        </Button>
                        <Button
                          size="sm"
                          variant="default"
                          disabled={isBusy}
                          onClick={() => void handleActionDecision(act.actionId, 'approved', true)}
                        >
                          <LightningIcon size={14} weight="fill" />
                          拍板并入今日待办
                        </Button>
                      </>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={isBusy}
                        onClick={() => void handleActionDecision(act.actionId, 'pending', false)}
                      >
                        撤回重审
                      </Button>
                    )}
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : null}

      {/* Tab 3: Video Drafts Review */}
      {tab === 'drafts' ? (
        visibleDrafts.length === 0 ? (
          <Empty className="my-8">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <VideoCameraIcon size={22} weight="duotone" />
              </EmptyMedia>
              <EmptyTitle>待审视频草稿已全部处理</EmptyTitle>
              <EmptyDescription>
                点右上角「显示已处理」可查看已排入营销看板或已跳过的视频成片。
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {visibleDrafts.map((draft) => {
              const isPending = draft.reviewStatus === 'pending';
              const isBusy = busyId === draft.draftId;
              const isCopied = copiedId === draft.draftId;
              const shortAccount = draft.account.split(/\s*\(/)[0] || draft.account;
              const fullCopyText = draft.commentContent
                ? `${draft.bodyContent}\n\n---\n二楼评论：\n${draft.commentContent}`
                : draft.bodyContent;

              return (
                <Card
                  key={draft.draftId}
                  className={`flex flex-col justify-between gap-3 rounded-xl p-4 ${
                    isPending ? 'border-border' : 'border-border/50 bg-muted/35 opacity-75'
                  }`}
                >
                  <div className="flex flex-col gap-2.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className="inline-block h-2 w-2 rounded-full"
                          style={{
                            backgroundColor: isPending ? 'var(--ym-green)' : 'var(--ym-subtle)',
                          }}
                        />
                        {draft.platforms.map((plat) => (
                          <Badge key={plat} size="sm" variant="secondary">
                            {plat}
                          </Badge>
                        ))}
                        <Badge size="sm" variant="outline">
                          {shortAccount}
                        </Badge>
                        {draft.assetDurationSec ? (
                          <span className="font-mono text-[11.5px] text-muted-foreground">
                            {Math.round(draft.assetDurationSec)}s
                          </span>
                        ) : null}
                      </div>
                      <span className="text-[12px] text-muted-foreground">
                        {formatChineseDate(draft.date)} {draft.time}
                      </span>
                    </div>

                    {draft.assetUrl ? (
                      <video
                        controls
                        playsInline
                        preload="metadata"
                        src={draft.assetUrl}
                        className="max-h-52 w-full rounded-lg bg-black object-contain"
                      />
                    ) : null}

                    <strong className="font-semibold text-[15px] text-foreground leading-[1.42]">
                      {draft.zhTitle || draft.title}
                    </strong>

                    <p className="line-clamp-3 whitespace-pre-line text-[13px] text-foreground/85 leading-[1.5]">
                      {draft.zhBody || draft.bodyContent}
                    </p>

                    <div className="flex items-center justify-between gap-2 rounded-lg border border-border/60 bg-[var(--ym-card)] px-3 py-2">
                      <details className="min-w-0 flex-1 text-[12px] text-muted-foreground">
                        <summary className="cursor-pointer select-none font-medium hover:text-foreground">
                          展开外发原文 ({draft.language || '原文'})
                        </summary>
                        <p className="mt-2 whitespace-pre-line text-[12.5px] text-foreground/90 leading-[1.48]">
                          {draft.bodyContent}
                        </p>
                      </details>

                      <Button
                        size="xs"
                        variant={isCopied ? 'default' : 'outline'}
                        className="shrink-0 self-start"
                        onClick={() =>
                          void copyDraft(
                            draft.draftId,
                            fullCopyText,
                            '发布文案已复制，可直接去平台粘贴',
                          )
                        }
                      >
                        {isCopied ? (
                          <>
                            <CheckIcon size={12} weight="bold" />
                            已复制
                          </>
                        ) : (
                          <>
                            <CopySimpleIcon size={12} weight="bold" />
                            复制文案
                          </>
                        )}
                      </Button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-border/60 border-t pt-2.5">
                    <Link
                      href="/marketing"
                      className="text-[12px] text-muted-foreground hover:text-foreground"
                    >
                      去营销看板 →
                    </Link>

                    <div className="flex flex-wrap items-center gap-1.5">
                      {isPending ? (
                        <>
                          <Button
                            size="sm"
                            variant="ghost"
                            disabled={isBusy}
                            onClick={() => void handleDraftReview(draft.draftId, 'skipped', false)}
                          >
                            跳过
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            disabled={isBusy}
                            onClick={() => void handleDraftReview(draft.draftId, 'approved', false)}
                          >
                            <CheckIcon size={14} weight="bold" />
                            仅标已审
                          </Button>
                          <Button
                            size="sm"
                            variant="default"
                            disabled={isBusy}
                            onClick={() => void handleDraftReview(draft.draftId, 'approved', true)}
                          >
                            <LightningIcon size={14} weight="fill" />
                            通过并排入营销看板
                          </Button>
                        </>
                      ) : (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={isBusy}
                          onClick={() => void handleDraftReview(draft.draftId, 'pending', false)}
                        >
                          撤回重审
                        </Button>
                      )}
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : null}

      {/* Tab 4: Active nt Dispatched Threads */}
      {tab === 'threads' ? (
        snapshot.activeThreads.length === 0 ? (
          <Empty className="my-8">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <CheckCircleIcon size={22} weight="duotone" />
              </EmptyMedia>
              <EmptyTitle>当前没有挂起的独立 Agent 线程</EmptyTitle>
              <EmptyDescription>所有派出的独立线程均已结单归档。</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {snapshot.activeThreads.map((t) => (
              <Card key={t.threadId} className="flex flex-col justify-between gap-3 rounded-xl p-4">
                <div className="flex flex-col gap-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span
                        className="inline-block h-2 w-2 rounded-full"
                        style={{ backgroundColor: 'var(--ym-blue)' }}
                      />
                      <Badge size="sm" variant="secondary">
                        进行中
                      </Badge>
                      {t.category ? (
                        <Badge size="sm" variant="outline">
                          {t.category}
                        </Badge>
                      ) : null}
                    </div>
                    <span className="text-[12px] text-muted-foreground">
                      派发于 {formatChineseDateTime(t.dispatchedAt)}
                    </span>
                  </div>

                  <strong className="font-semibold text-[15px] text-foreground leading-[1.4]">
                    {t.title}
                  </strong>

                  {t.summary ? (
                    <p className="text-[13px] text-muted-foreground leading-[1.48]">{t.summary}</p>
                  ) : null}
                </div>

                <div className="flex items-center justify-between gap-2 border-border/60 border-t pt-2.5">
                  <Link
                    href="/board"
                    className="text-[12px] text-muted-foreground hover:text-foreground"
                  >
                    查看主线看板 →
                  </Link>
                  {t.url ? (
                    <a
                      href={t.url}
                      className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1 font-medium text-[12.5px] text-foreground transition-colors hover:bg-muted"
                    >
                      打开线程
                      <ArrowSquareOutIcon size={13} weight="bold" />
                    </a>
                  ) : null}
                </div>
              </Card>
            ))}
          </div>
        )
      ) : null}
    </div>
  );
}
