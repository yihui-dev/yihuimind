import {
  ArrowRightIcon,
  ChartBarIcon,
  GitBranchIcon,
  KanbanIcon,
  MegaphoneIcon,
  TrayIcon,
} from '@phosphor-icons/react/dist/ssr';
import Link from 'next/link';

import { Card } from '@/components/ui/card';
import { pick, type Locale } from '@/lib/i18n';
import type { P0PulseSummary } from '@/lib/p0-pulse';

export type CockpitMetrics = {
  todayTodo: number;
  todayDone: number;
  todayDeliveries: number;
  pendingReview: number;
  pendingP0: number;
  pendingActions: number;
  pendingDrafts?: number;
  activeThreads: number;
  latestThreadTitle?: string;
  p0Pulse?: P0PulseSummary;
  modules?: {
    dashboard: boolean;
    marketing: boolean;
    inbox: boolean;
  };
};

function fmtDelta(delta: number | null | undefined): string {
  if (delta == null) return '';
  return delta > 0 ? ` +${delta}%` : delta < 0 ? ` ${delta}%` : ' 0%';
}

export function HomeCockpitStrip({
  metrics,
  locale = 'zh',
}: {
  metrics: CockpitMetrics;
  locale?: Locale;
}) {
  const t = <T,>(zh: T, en: T) => pick(locale, zh, en);
  const mods = metrics.modules ?? { dashboard: true, marketing: true, inbox: true };
  const totalInbox = metrics.pendingP0 + metrics.pendingActions;
  const pulseItems = metrics.p0Pulse?.projects ?? [];
  const totalUv = pulseItems.reduce((acc, item) => acc + (item.visitors ?? 0), 0);
  const totalSignups = pulseItems.reduce((acc, item) => acc + (item.signups ?? 0), 0);
  const hasAnyVisitors = pulseItems.some((item) => item.visitors != null);
  const pulseSub = hasAnyVisitors
    ? pulseItems
        .map(
          (item) =>
            `${item.label} ${(item.visitors ?? 0).toLocaleString()}${fmtDelta(item.deltaPct)}`,
        )
        .join(' · ')
    : t('点此查看项目看板曲线', 'Open project metrics dashboard');
  const primaryDelta = pulseItems[0]?.deltaPct ?? 0;

  const cards = [
    ...(mods.dashboard
      ? [
          {
            href: '/dashboard',
            label: t(
              `核心项目昨日流量${totalSignups > 0 ? ` · +${totalSignups} 注册` : ''}`,
              `Yesterday Traffic${totalSignups > 0 ? ` · +${totalSignups} signups` : ''}`,
            ),
            value: totalUv > 0 ? totalUv.toLocaleString('en-US') : '—',
            unit: 'UV',
            sub: pulseSub,
            dotColor: primaryDelta >= 0 ? 'var(--ym-green)' : 'var(--ym-yellow)',
            Icon: ChartBarIcon,
          },
        ]
      : []),
    {
      href: '/board',
      label: t('今日主线待办', "Today's Tasks"),
      value: `${metrics.todayTodo}`,
      unit: t('项待做', 'to do'),
      sub:
        metrics.todayDone > 0
          ? t(`今日已完成 ${metrics.todayDone} 项`, `${metrics.todayDone} completed today`)
          : metrics.todayTodo === 0
            ? t('今日任务已清空', 'All caught up today')
            : t('点此进看板切状态', 'Open mainline board'),
      dotColor: metrics.todayTodo > 0 ? 'var(--ym-green)' : 'var(--ym-subtle)',
      Icon: KanbanIcon,
    },
    ...(mods.marketing
      ? [
          {
            href: '/marketing',
            label: t('今日内容排期', "Today's Schedule"),
            value: `${metrics.todayDeliveries}`,
            unit: t('条排期', 'posts'),
            sub:
              metrics.pendingReview > 0
                ? t(
                    `另有 ${metrics.pendingReview} 条待审草稿`,
                    `${metrics.pendingReview} draft(s) awaiting review`,
                  )
                : t('全部排期状态正常', 'Schedule is on track'),
            dotColor:
              metrics.pendingReview > 0
                ? 'var(--ym-yellow)'
                : metrics.todayDeliveries > 0
                  ? 'var(--ym-blue)'
                  : 'var(--ym-subtle)',
            Icon: MegaphoneIcon,
          },
        ]
      : []),
    ...(mods.inbox
      ? [
          {
            href:
              totalInbox === 0 && (metrics.pendingDrafts ?? 0) > 0 ? '/inbox?tab=drafts' : '/inbox',
            label: t('待拍板 · 收件箱', 'Approval Inbox'),
            value: `${totalInbox > 0 ? totalInbox : (metrics.pendingDrafts ?? 0)}`,
            unit:
              totalInbox > 0
                ? t('项待批', 'pending')
                : (metrics.pendingDrafts ?? 0) > 0
                  ? t('条审稿', 'drafts')
                  : t('项待批', 'pending'),
            sub:
              metrics.pendingP0 > 0
                ? t(
                    `含 ${metrics.pendingP0} 条高优信号${(metrics.pendingDrafts ?? 0) > 0 ? ` · ${metrics.pendingDrafts} 条草稿` : ''}`,
                    `${metrics.pendingP0} P0 signal(s)${(metrics.pendingDrafts ?? 0) > 0 ? ` · ${metrics.pendingDrafts} draft(s)` : ''}`,
                  )
                : metrics.pendingActions > 0
                  ? t(
                      `${metrics.pendingActions} 个 Agent 提案待拍板`,
                      `${metrics.pendingActions} agent proposal(s) to review`,
                    )
                  : (metrics.pendingDrafts ?? 0) > 0
                    ? t(
                        `${metrics.pendingDrafts} 条媒体草稿待审`,
                        `${metrics.pendingDrafts} draft(s) awaiting review`,
                      )
                    : t('信号与草稿已清空', 'Inbox clear'),
            dotColor:
              metrics.pendingP0 > 0
                ? 'var(--ym-blue)'
                : totalInbox > 0 || (metrics.pendingDrafts ?? 0) > 0
                  ? 'var(--ym-green)'
                  : 'var(--ym-subtle)',
            Icon: TrayIcon,
          },
          {
            href: '/inbox?tab=threads',
            label: t('进行中 Agent 线程', 'Active Agents'),
            value: `${metrics.activeThreads}`,
            unit: t('个活跃', 'running'),
            sub: metrics.latestThreadTitle
              ? metrics.latestThreadTitle
              : t('暂无未结单的独立线程', 'No active agent threads'),
            dotColor: metrics.activeThreads > 0 ? 'var(--ym-blue)' : 'var(--ym-subtle)',
            Icon: GitBranchIcon,
          },
        ]
      : []),
  ];

  const colsClass =
    cards.length >= 5
      ? 'lg:grid-cols-5'
      : cards.length === 4
        ? 'lg:grid-cols-4'
        : cards.length === 3
          ? 'lg:grid-cols-3'
          : 'lg:grid-cols-2';

  return (
    <section aria-label={t('今日概览', 'Daily Overview')} className="mb-5">
      <div className={`grid grid-cols-2 gap-3 ${colsClass}`}>
        {cards.map(({ href, label, value, unit, sub, dotColor, Icon }) => (
          <Card
            key={href}
            render={<Link href={href} />}
            className="group flex flex-col justify-between gap-2 rounded-xl p-3.5 transition-[transform,border-color,box-shadow] duration-150 hover:-translate-y-0.5 hover:border-foreground/18 hover:shadow-md/5"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5 text-[12px] font-medium text-muted-foreground">
                <span
                  className="inline-block h-2 w-2 shrink-0 rounded-full"
                  style={{ backgroundColor: dotColor }}
                />
                <span className="truncate">{label}</span>
              </div>
              <Icon
                size={15}
                weight="duotone"
                className="shrink-0 text-muted-foreground transition-colors group-hover:text-foreground"
                aria-hidden="true"
              />
            </div>

            <div className="flex items-baseline gap-1.5 pt-0.5">
              <strong className="font-semibold font-mono text-[22px] text-foreground leading-none tabular-nums">
                {value}
              </strong>
              <span className="font-medium text-[12px] text-muted-foreground">{unit}</span>
            </div>

            <div className="flex items-center justify-between gap-1.5 border-border/50 border-t pt-2 text-[11.5px] text-muted-foreground">
              <span className="truncate">{sub}</span>
              <ArrowRightIcon
                size={12}
                weight="bold"
                className="shrink-0 opacity-0 transition-opacity group-hover:opacity-100"
                aria-hidden="true"
              />
            </div>
          </Card>
        ))}
      </div>
    </section>
  );
}
