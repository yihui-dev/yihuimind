'use client';

import { ConfigProvider, Table } from 'antd';
import type { TableColumnsType } from 'antd';
import { useEffect, useMemo, useState } from 'react';

import { yihuimindConfig } from '@/lib/config';
import { channelIconUrl, channelMeta, type MarketingAction } from '@/lib/marketing-actions';
import type {
  DailyRow,
  DashboardData,
  EventsHealthFile,
  FeedbackFile,
  FunnelFile,
  FunnelSeries,
  SourceState,
  WebBundle,
} from '@/lib/metrics';

import { ActionHeatmap } from './action-heatmap';
import { Chart } from './chart';
import { sessionLayeringNote, summarizeSessionWindow } from './session-metrics';
import styles from './project-dashboard.module.css';

type ProjectKey = string;
type RangeDays = 7 | 30 | 90;

const PROJECTS: { key: ProjectKey; label: string; logo?: string }[] =
  yihuimindConfig.dashboard.projects;

const C = {
  s1: '#2a78d6',
  s2: '#eb6834',
  s3: '#1baf7a',
  prev: '#b8b8b4',
  grid: 'rgba(0,0,0,.06)',
  txt: '#8a8a8a',
  ink: '#202020',
};

/* ---------- 日期与聚合 ---------- */
const DAY = 86_400_000;
const toDate = (s: string) => new Date(`${s}T00:00:00Z`);
const toKey = (d: Date) => d.toISOString().slice(0, 10);
const addDays = (s: string, n: number) => toKey(new Date(toDate(s).getTime() + n * DAY));
const short = (s: string) => s.slice(5).replace('-', '/');
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function dateRange(from: string, to: string) {
  const out: string[] = [];
  for (let t = toDate(from).getTime(); t <= toDate(to).getTime(); t += DAY)
    out.push(toKey(new Date(t)));
  return out;
}
function latestDate(rows: DailyRow[]) {
  return rows.length ? rows.reduce((m, r) => (r.date > m ? r.date : m), rows[0].date) : null;
}
function rowsIn(rows: DailyRow[], end: string, days: number, offset = 0) {
  const to = addDays(end, -offset);
  const from = addDays(to, -(days - 1));
  return rows.filter((r) => r.date >= from && r.date <= to);
}
function sum(rows: DailyRow[], field: string) {
  let s = 0;
  let seen = false;
  for (const r of rows) {
    const v = num(r[field]);
    if (v != null) {
      s += v;
      seen = true;
    }
  }
  return seen ? s : null;
}
function avg(rows: DailyRow[], field: string) {
  const vals = rows.map((r) => num(r[field])).filter((v): v is number => v != null);
  return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
}
function pct(a: number | null, b: number | null) {
  if (a == null || b == null || b === 0) return null;
  return ((a - b) / b) * 100;
}
/** 上期窗口至少要有 80% 的天数有数，否则不做环比（避免数据刚开始收集时出现 +1000% 这类假增长）。 */
function covered(rows: DailyRow[], field: string, days: number) {
  return rows.filter((r) => num(r[field]) != null).length >= Math.ceil(days * 0.8);
}
function cmp(
  cur: DailyRow[],
  prev: DailyRow[],
  field: string,
  days: number,
  agg: (rows: DailyRow[], field: string) => number | null = sum,
) {
  if (!covered(prev, field, days) || !covered(cur, field, Math.min(days, cur.length || days)))
    return null;
  return pct(agg(cur, field), agg(prev, field));
}
function fmt(v: number | null, digits = 0) {
  if (v == null) return '—';
  if (Math.abs(v) >= 10_000) return `${(v / 1000).toFixed(1)}k`;
  return v.toLocaleString('en-US', { maximumFractionDigits: digits });
}
function seriesFor(rows: DailyRow[], dates: string[], field: string) {
  const map = new Map(rows.map((r) => [r.date, num(r[field])]));
  return dates.map((d) => map.get(d) ?? null);
}

/* ---------- 单日取值 ---------- */
// 单日区块既要读原始字段（visitors），也要读派生值（参与率 = engaged / sessions），
// 所以取值器允许是字段名或函数；缺行时一律返回 null，不拿最近一行冒充。
type Getter = string | ((r: DailyRow) => number | null);
const get = (r: DailyRow | undefined, g: Getter) =>
  r == null ? null : typeof g === 'string' ? num(r[g]) : g(r);
function seriesBy(rows: DailyRow[], dates: string[], g: Getter) {
  const map = new Map(rows.map((r) => [r.date, r]));
  return dates.map((d) => get(map.get(d), g));
}
const rowAt = (rows: DailyRow[], d: string) => rows.find((r) => r.date === d);
/** a / b 的百分比；b 为 0 或缺失时不算。 */
const ratio = (a: string, b: string) => (r: DailyRow) => {
  const x = num(r[a]);
  const y = num(r[b]);
  return x != null && y ? (x / y) * 100 : null;
};
const seconds = (field: string) => (r: DailyRow) => {
  const v = num(r[field]);
  return v == null ? null : v / 1000;
};
const G = {
  engaged: ratio('engaged_sessions', 'sessions'),
  bounce: ratio('bounced_sessions', 'sessions'),
  active: seconds('avg_active_duration_ms'),
  ctr: ratio('clicks', 'impressions'),
  churn: (r: DailyRow) => {
    const v = num(r.voluntary_churn);
    const i = num(r.involuntary_churn);
    return v == null && i == null ? null : (v ?? 0) + (i ?? 0);
  },
};
const pctText = (v: number | null, digits = 1) => (v == null ? '—' : `${v.toFixed(digits)}%`);
const secText = (v: number | null) => (v == null ? '—' : `${v.toFixed(0)}s`);
const WEEKDAY = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const weekday = (s: string) => WEEKDAY[toDate(s).getUTCDay()];
/** 视图的「最新一天」以 OA 为准（无 OA 时回退 GSC）；单日区块和顶部日期选择器默认都落在这天。 */
const webEnd = (b: WebBundle) =>
  latestDate(b.oaDaily.rows) ?? latestDate(b.gscDaily.rows) ?? '2026-09-19';

/* ---------- 公共 ECharts 片段 ---------- */
const tip = {
  trigger: 'axis',
  backgroundColor: '#fff',
  borderColor: 'rgba(0,0,0,.1)',
  textStyle: { color: C.ink, fontSize: 12 },
  axisPointer: { type: 'line', lineStyle: { color: 'rgba(0,0,0,.25)' } },
};
const xAxis = (data: string[], extra: Record<string, unknown> = {}) => ({
  type: 'category',
  boundaryGap: false,
  data,
  axisLine: { lineStyle: { color: C.grid } },
  axisTick: { show: false },
  axisLabel: { color: C.txt, fontSize: 11, interval: Math.max(0, Math.floor(data.length / 6) - 1) },
  ...extra,
});
const yAxis = (extra: Record<string, unknown> = {}) => ({
  type: 'value',
  splitLine: { lineStyle: { color: C.grid } },
  axisLabel: {
    color: C.txt,
    fontSize: 11,
    formatter: (v: number) => (v >= 1000 ? `${v / 1000}k` : v),
  },
  splitNumber: 3,
  ...extra,
});
const legend = (data?: string[]) => ({
  top: 0,
  right: 0,
  icon: 'roundRect',
  itemWidth: 10,
  itemHeight: 3,
  textStyle: { color: C.txt, fontSize: 11 },
  data,
});

function lineOption(
  dates: string[],
  series: {
    name: string;
    data: (number | null)[];
    color: string;
    dashed?: boolean;
    area?: boolean;
  }[],
  opts: { yMax?: number; yMin?: number } = {},
) {
  return {
    tooltip: tip,
    legend: series.length > 1 ? legend() : undefined,
    grid: { left: 40, right: 10, top: series.length > 1 ? 26 : 10, bottom: 22 },
    xAxis: xAxis(dates.map(short)),
    yAxis: yAxis({ max: opts.yMax, min: opts.yMin }),
    series: series.map((s) => ({
      name: s.name,
      type: 'line',
      data: s.data,
      showSymbol: false,
      connectNulls: false,
      lineStyle: { width: s.dashed ? 1.5 : 2, type: s.dashed ? 'dashed' : 'solid', color: s.color },
      itemStyle: { color: s.color },
      areaStyle: s.area ? { color: 'rgba(42,120,214,.06)' } : undefined,
    })),
  };
}
function stackedBarOption(
  dates: string[],
  series: { name: string; data: (number | null)[]; color: string }[],
) {
  return {
    tooltip: { ...tip, axisPointer: { type: 'shadow' } },
    legend: legend(),
    grid: { left: 36, right: 10, top: 26, bottom: 22 },
    xAxis: xAxis(dates.map(short), { boundaryGap: true }),
    yAxis: yAxis(),
    series: series.map((s, i) => ({
      name: s.name,
      type: 'bar',
      stack: 'a',
      data: s.data,
      barWidth: '60%',
      itemStyle: { color: s.color, borderRadius: i === series.length - 1 ? [3, 3, 0, 0] : 0 },
    })),
  };
}
function hBarOption(
  cats: string[],
  vals: (number | null)[],
  opts: {
    prev?: (number | null)[];
    left?: number;
    label?: (v: number | null) => string;
    color?: string;
  } = {},
) {
  const series: Record<string, unknown>[] = [
    {
      name: '本期',
      type: 'bar',
      data: vals.map((v) => v ?? 0),
      barWidth: 10,
      itemStyle: { color: opts.color ?? C.s1, borderRadius: [0, 4, 4, 0] },
      label: {
        show: true,
        position: 'right',
        fontSize: 11,
        color: C.ink,
        formatter: (p: { dataIndex: number }) =>
          opts.label ? opts.label(vals[p.dataIndex]) : fmt(vals[p.dataIndex]),
      },
    },
  ];
  if (opts.prev)
    series.push({
      name: '上期',
      type: 'bar',
      data: opts.prev.map((v) => v ?? 0),
      barWidth: 6,
      itemStyle: { color: C.prev, borderRadius: 2 },
    });
  return {
    tooltip: { ...tip, axisPointer: { type: 'shadow' } },
    legend: opts.prev ? { ...legend(), itemHeight: 6 } : undefined,
    grid: { left: opts.left ?? 110, right: 48, top: opts.prev ? 24 : 6, bottom: 6 },
    xAxis: yAxis({ axisLabel: { show: false }, splitLine: { show: false } }),
    yAxis: {
      type: 'category',
      data: cats,
      inverse: true,
      axisTick: { show: false },
      axisLine: { show: false },
      axisLabel: { color: C.ink, fontSize: 11.5 },
    },
    series,
  };
}
function twoGridOption(
  dates: string[],
  a: (number | null)[],
  b: (number | null)[],
  na: string,
  nb: string,
) {
  return {
    tooltip: tip,
    axisPointer: { link: [{ xAxisIndex: 'all' }] },
    grid: [
      { left: 44, right: 10, top: 22, height: '34%' },
      { left: 44, right: 10, top: '58%', height: '34%' },
    ],
    xAxis: [
      xAxis(dates.map(short), { gridIndex: 0, axisLabel: { show: false } }),
      xAxis(dates.map(short), { gridIndex: 1 }),
    ],
    yAxis: [
      yAxis({
        gridIndex: 0,
        name: na,
        nameTextStyle: { color: C.txt, fontSize: 11, align: 'left' },
      }),
      yAxis({
        gridIndex: 1,
        name: nb,
        nameTextStyle: { color: C.txt, fontSize: 11, align: 'left' },
      }),
    ],
    series: [
      {
        name: na,
        type: 'line',
        data: a,
        showSymbol: false,
        lineStyle: { width: 2 },
        itemStyle: { color: C.s1 },
        xAxisIndex: 0,
        yAxisIndex: 0,
      },
      {
        name: nb,
        type: 'line',
        data: b,
        showSymbol: false,
        lineStyle: { width: 2 },
        itemStyle: { color: C.s2 },
        xAxisIndex: 1,
        yAxisIndex: 1,
      },
    ],
  };
}

/* ---------- 小组件 ---------- */
function Kpi({
  label,
  value,
  delta,
  suffix = '',
  spark,
  vs = '上期',
  extra,
}: {
  label: string;
  value: string;
  delta?: number | null;
  suffix?: string;
  spark?: (number | null)[];
  vs?: string;
  extra?: React.ReactNode;
}) {
  const dir = delta == null ? '' : delta >= 0 ? styles.up : styles.down;
  const arrow = delta == null ? '' : delta >= 0 ? '▲ ' : '▼ ';
  const sparkOption = useMemo(
    () =>
      spark
        ? {
            grid: { left: 0, right: 0, top: 2, bottom: 2 },
            xAxis: { type: 'category', show: false, data: spark.map((_, i) => i) },
            yAxis: { type: 'value', show: false, min: (v: { min: number }) => v.min * 0.8 },
            tooltip: { show: false },
            series: [
              {
                type: 'line',
                data: spark,
                showSymbol: false,
                lineStyle: { width: 1.5, color: C.s1 },
                areaStyle: { color: 'rgba(42,120,214,.10)' },
              },
            ],
          }
        : null,
    [spark],
  );
  return (
    <div className={styles.kpi}>
      <div className={styles.kpiLabel} title={label}>
        {label}
      </div>
      <div className={styles.kpiValue}>{value}</div>
      <div className={styles.kpiDelta}>
        {delta == null ? (
          suffix || `无${vs}数据`
        ) : (
          <>
            <span className={dir}>
              {arrow}
              {Math.abs(delta).toFixed(1)}%
            </span>{' '}
            vs {vs}
            {suffix}
          </>
        )}
        {extra}
      </div>
      {sparkOption && (
        <div style={{ marginTop: 4 }}>
          <Chart option={sparkOption} height={26} ariaLabel={`${label} 近 14 天走势`} />
        </div>
      )}
    </div>
  );
}

/** 单日 KPI：某一天的值、vs 前一天、vs 上周同日、近 14 天火花线。这一天没有数就只显示 —，并说明缺的是哪一段。 */
function DayKpi({
  rows,
  day,
  get: g,
  label,
  format = (v) => fmt(v),
  spark = true,
  invert = false,
  missing = '这天没有这项数据',
}: {
  rows: DailyRow[];
  day: string;
  get: Getter;
  label: string;
  format?: (v: number | null) => string;
  spark?: boolean;
  invert?: boolean;
  missing?: string;
}) {
  const v = get(rowAt(rows, day), g);
  const d1 = get(rowAt(rows, addDays(day, -1)), g);
  const d7 = get(rowAt(rows, addDays(day, -7)), g);
  const dod = invert ? pct(d1, v) : pct(v, d1);
  const wow = invert ? pct(d7, v) : pct(v, d7);
  const extra =
    v == null || wow == null ? null : (
      <>
        {' '}
        ·{' '}
        <span className={wow >= 0 ? styles.up : styles.down}>
          {wow >= 0 ? '▲ ' : '▼ '}
          {Math.abs(wow).toFixed(1)}%
        </span>{' '}
        vs 上周同日
      </>
    );
  const sparkData = useMemo(
    () => (spark ? seriesBy(rows, dateRange(addDays(day, -13), day), g) : undefined),
    [spark, rows, day, g],
  );
  // 算不出环比有两种原因，说清楚是哪种：基数为 0（那天有数据，就是 0，涨幅无意义）和那天根本没数。
  // suffix 只在算不出环比时才用（Kpi 在有环比时会把它接在「vs 前一天」后面）。
  const noDelta =
    dod != null ? '' : v == null ? missing : d1 === 0 ? '前一天为 0，涨幅不计' : '前一天无数据';
  return (
    <Kpi
      label={label}
      value={format(v)}
      delta={dod}
      vs="前一天"
      suffix={noDelta}
      extra={extra}
      spark={sparkData}
    />
  );
}

/**
 * 顶部单日日期选择器：‹ › 只在有数据的日子之间跳；直接输日期也行，没数据的日子单日区块会自己说明。
 *
 * 样式上刻意和「区间」的圆角胶囊拉开差别（方角、像输入框），因为两者不是一组单选：
 * 区间管总览 / 趋势 / 漏斗 / 拆分，这里只管最上面的单日区块。
 */
function DayPicker({
  day,
  latest,
  dates,
  onPick,
}: {
  day: string | null;
  latest: string;
  dates: string[];
  onPick: (d: string | null) => void;
}) {
  const cur = day ?? latest;
  const prevD = [...dates].reverse().find((d) => d < cur);
  const nextD = dates.find((d) => d > cur);
  const pick = (d: string | undefined) => {
    if (d) onPick(d === latest ? null : d);
  };
  return (
    <div className={styles.ctl}>
      <span className={styles.ctlLabel}>单日</span>
      <div className={styles.dayPick} role="group" aria-label="单日日期">
        <button
          type="button"
          onClick={() => pick(prevD)}
          disabled={!prevD}
          aria-label="前一个有数据的日子"
          title={prevD ?? '没有更早的数据'}
        >
          ‹
        </button>
        <input
          type="date"
          value={cur}
          min={dates[0]}
          max={dates[dates.length - 1]}
          onChange={(e) => pick(e.target.value)}
          aria-label="选择日期"
        />
        <button
          type="button"
          onClick={() => pick(nextD)}
          disabled={!nextD}
          aria-label="后一个有数据的日子"
          title={nextD ?? '已经是最新'}
        >
          ›
        </button>
      </div>
      {/* 不管选没选，都把「最新是哪天」摆出来；选中最新时是说明文字，否则是一键回去的按钮。 */}
      {cur === latest ? (
        <span className={styles.dayLatestOn}>已是最新</span>
      ) : (
        <button type="button" className={styles.dayLatest} onClick={() => onPick(null)}>
          回到最新 {short(latest)}
        </button>
      )}
    </div>
  );
}

function SectionTitle({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={styles.h2}>
      {title}
      {hint && <small>{hint}</small>}
      {children}
    </div>
  );
}

function Card({
  title,
  right,
  wide,
  children,
}: {
  title: string;
  right?: React.ReactNode;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className={`${styles.card} ${wide ? styles.wide : ''}`}>
      <div className={styles.cardTitle}>
        <span>{title}</span>
        {right && <span className={styles.right}>{right}</span>}
      </div>
      {children}
    </div>
  );
}

const Pill = ({ status }: { status: string }) => (
  <span
    className={`${styles.pill} ${status === 'ok' ? styles.pillOk : status === 'warn' ? styles.pillWarn : styles.pillMiss}`}
  >
    {status === 'ok' ? '已接 OA' : status === 'warn' ? '未进 OA' : '缺埋点'}
  </span>
);

const Delta = ({ a, b }: { a: number | null; b: number | null }) => {
  const p = pct(a, b);
  if (b === 0 && a) return <span className={styles.up}>新</span>;
  if (p == null) return <span>—</span>;
  return (
    <span className={p >= 0 ? styles.up : styles.down}>
      {p >= 0 ? '+' : ''}
      {p.toFixed(0)}%
    </span>
  );
};

const tableTheme = {
  components: {
    Table: {
      cellPaddingBlockSM: 5,
      cellPaddingInlineSM: 6,
      headerBg: 'transparent',
      fontSize: 12.5,
    },
  },
};
function MiniTable<T extends object>({
  rows,
  columns,
  rowKey,
}: {
  rows: T[];
  columns: TableColumnsType<T>;
  rowKey: string | ((r: T) => string);
}) {
  if (!rows.length) return <div className={styles.empty}>暂无数据</div>;
  return (
    <ConfigProvider theme={tableTheme}>
      <Table<T>
        size="small"
        pagination={false}
        columns={columns}
        dataSource={rows}
        rowKey={rowKey}
        scroll={{ x: true }}
      />
    </ConfigProvider>
  );
}

/* ---------- 营销动作 ---------- */
function actionImpact(action: MarketingAction, rows: DailyRow[], field: string) {
  if (action.impact) return action.impact;
  const before = rowsIn(rows, addDays(action.date, -1), 7);
  const after = rows.filter((r) => r.date >= action.date && r.date <= addDays(action.date, 6));
  const b = avg(before, field);
  const a = avg(after, field);
  return {
    metric: field,
    before7: b,
    after7: a,
    delta: b && a != null ? (a - b) / b : null,
    computedAt: '',
  };
}

function ActionsBlock({
  actions,
  rows,
  field,
  metricLabel,
  projectKey,
  end: dataEnd,
  pickedDay,
  onPick,
}: {
  actions: MarketingAction[];
  rows: DailyRow[];
  field: string;
  metricLabel: string;
  projectKey: ProjectKey;
  end: string;
  pickedDay: string | null;
  onPick: (d: string | null) => void;
}) {
  // 热力图右端取「数据最新日」和「最新动作日」的较大者，避免 Apple 数据滞后时把刚记的动作挤出范围。
  const latestAction = actions.reduce((m, a) => (a.date > m ? a.date : m), '');
  const end = latestAction > dataEnd ? latestAction : dataEnd;
  const start = addDays(end, -90);
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    actions.forEach((a) => m.set(a.date, (m.get(a.date) ?? 0) + 1));
    return m;
  }, [actions]);
  const recent30 = actions.filter((a) => a.date > addDays(end, -30) && a.date <= end);
  const byChannel = useMemo(() => {
    const m = new Map<string, number>();
    recent30.forEach((a) => m.set(a.channel, (m.get(a.channel) ?? 0) + 1));
    return [...m.entries()].sort((a, b) => b[1] - a[1]);
  }, [recent30]);

  const listed = pickedDay
    ? actions.filter((a) => a.date === pickedDay)
    : actions.filter((a) => a.date > addDays(end, -14));
  const sorted = [...listed].sort((a, b) => b.date.localeCompare(a.date));

  return (
    <>
      <SectionTitle
        title="营销动作"
        hint={`近 90 天 · 点击格子看当天详情 · 数据来自 marketing-actions/${projectKey}.json`}
      >
        <span className={`${styles.badge} ${styles.badgeAct}`}>由营销台账记录</span>
      </SectionTitle>
      <div className={styles.actions}>
        <Card
          title="动作热力图"
          right={
            <>
              <span>
                近 30 天 {recent30.length} 条 · 活跃 {new Set(recent30.map((a) => a.date)).size} 天
              </span>
              <span className={styles.hint} title="对 Agent 说「记一条营销动作」即可补记">
                ＋ 记一条
              </span>
            </>
          }
        >
          <ActionHeatmap
            actions={actions}
            startDate={start}
            endDate={end}
            onPick={onPick}
            pickedDay={pickedDay}
          />
          <div className={styles.chips}>
            {byChannel.length === 0 && <span className={styles.empty}>近 30 天没有登记动作</span>}
            {byChannel.map(([ch, n]) => (
              <span className={styles.chip} key={ch}>
                <img src={channelIconUrl(ch)} alt="" />
                {channelMeta(ch).label} {n}
              </span>
            ))}
          </div>
        </Card>
        <Card
          title={pickedDay ? `${pickedDay} 的动作` : '最近 14 天动作'}
          right={
            pickedDay ? (
              <button type="button" className={styles.hint} onClick={() => onPick(null)}>
                返回最近 14 天
              </button>
            ) : undefined
          }
        >
          <div className={styles.actionList}>
            {sorted.length === 0 && (
              <div className={styles.empty}>
                {pickedDay ? '这天没有记录动作。' : '最近 14 天没有登记动作。'}告诉
                Agent「今天在小红书发了……」即可补记。
              </div>
            )}
            {sorted.map((a) => {
              const imp = actionImpact(a, rows, field);
              const d = imp.delta == null ? null : imp.delta * 100;
              return (
                <div className={styles.actionItem} key={a.id}>
                  <img src={channelIconUrl(a.channel)} alt={channelMeta(a.channel).label} />
                  <div>
                    <div className={styles.actionTitle}>
                      {a.url ? (
                        <a href={a.url} target="_blank" rel="noreferrer">
                          {a.title}
                        </a>
                      ) : (
                        a.title
                      )}
                    </div>
                    <div className={styles.actionMeta}>
                      <span>{a.date}</span>
                      <span>
                        {channelMeta(a.channel).label} · {a.type}
                      </span>
                      {a.metrics && Object.keys(a.metrics).length > 0 && (
                        <span>
                          {Object.entries(a.metrics)
                            .map(([k, v]) => `${k} ${v}`)
                            .join(' · ')}
                        </span>
                      )}
                    </div>
                    <div className={styles.actionEffect}>
                      T+7 {metricLabel}日均{' '}
                      {d == null ? (
                        <span>—（数据不足）</span>
                      ) : (
                        <b className={d >= 0 ? styles.up : styles.down}>
                          {d >= 0 ? '+' : ''}
                          {d.toFixed(0)}%
                        </b>
                      )}{' '}
                      vs 前 7 天{a.note ? ` · ${a.note}` : ''}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      </div>
    </>
  );
}

function TrendWithActions({
  dates,
  current,
  previous,
  actions,
  name,
  range,
  highlight,
}: {
  dates: string[];
  current: (number | null)[];
  previous: (number | null)[];
  actions: MarketingAction[];
  name: string;
  range: RangeDays;
  highlight?: string | null;
}) {
  const option = useMemo(() => {
    const byDate = new Map<string, MarketingAction[]>();
    actions.forEach((a) => byDate.set(a.date, [...(byDate.get(a.date) ?? []), a]));
    const milestones = actions
      .filter((a) => a.type === 'launch' || a.type === 'release')
      .map((a) => dates.indexOf(a.date))
      .filter((i) => i >= 0);
    // 顶部选中的日子用实线标出来，和发布节点的绿色虚线区分开。
    const hi = highlight ? dates.indexOf(highlight) : -1;
    const markData: Record<string, unknown>[] = milestones.map((i) => ({ xAxis: i }));
    if (hi >= 0)
      markData.push({
        xAxis: hi,
        lineStyle: { color: C.s2, type: 'solid', width: 1.5 },
        label: {
          show: true,
          formatter: short(dates[hi]),
          position: 'insideEndTop',
          fontSize: 10,
          color: C.s2,
        },
      });
    return {
      tooltip: {
        ...tip,
        formatter: (
          ps: {
            dataIndex: number;
            seriesType: string;
            seriesName: string;
            value: number | number[];
            marker: string;
          }[],
        ) => {
          const i = ps[0].dataIndex;
          const d = dates[i];
          let s = `<b>${d}</b><br/>`;
          ps.filter((p) => p.seriesType === 'line').forEach((p) => {
            s += `${p.marker}${p.seriesName}：<b>${p.value ?? '—'}</b><br/>`;
          });
          const acts = byDate.get(d) ?? [];
          if (acts.length)
            s += `<div style="margin-top:4px;border-top:1px solid #eee;padding-top:4px;color:#666">营销动作 ${acts.length} 条</div>${acts.map((a) => `· ${channelMeta(a.channel).label}：${a.title}`).join('<br/>')}`;
          return s;
        },
      },
      legend: legend([name, '上一个 90 天', '营销动作']),
      axisPointer: { link: [{ xAxisIndex: 'all' }] },
      grid: [
        { left: 44, right: 12, top: 26, bottom: 96 },
        { left: 44, right: 12, height: 34, bottom: 44 },
      ],
      xAxis: [
        xAxis(dates.map(short), { gridIndex: 0, axisLabel: { show: false } }),
        xAxis(dates.map(short), {
          gridIndex: 1,
          axisLabel: { color: C.txt, fontSize: 11, interval: 13 },
        }),
      ],
      yAxis: [
        yAxis({ gridIndex: 0 }),
        { type: 'value', gridIndex: 1, min: 0, max: 3, show: false },
      ],
      dataZoom: [
        {
          type: 'slider',
          xAxisIndex: [0, 1],
          height: 14,
          bottom: 10,
          borderColor: 'transparent',
          fillerColor: 'rgba(42,120,214,.12)',
          handleSize: 12,
          start: Math.max(0, 100 - (range / 90) * 100),
          end: 100,
          textStyle: { fontSize: 10, color: C.txt },
        },
      ],
      series: [
        {
          name,
          type: 'line',
          data: current,
          showSymbol: false,
          lineStyle: { width: 2 },
          itemStyle: { color: C.s1 },
          areaStyle: { color: 'rgba(42,120,214,.06)' },
          markLine: {
            silent: true,
            symbol: 'none',
            lineStyle: { color: C.s3, type: 'dashed', width: 1 },
            label: { show: false },
            data: markData,
          },
        },
        {
          name: '上一个 90 天',
          type: 'line',
          data: previous,
          showSymbol: false,
          lineStyle: { width: 1.5, type: 'dashed', color: C.prev },
          itemStyle: { color: C.prev },
        },
        {
          name: '营销动作',
          type: 'scatter',
          xAxisIndex: 1,
          yAxisIndex: 1,
          symbol: 'circle',
          itemStyle: { color: C.ink },
          symbolSize: (v: number[]) => 6 + v[2] * 4,
          label: {
            show: true,
            position: 'inside',
            color: '#fff',
            fontSize: 9,
            formatter: (p: { value: number[] }) => (p.value[2] > 1 ? p.value[2] : ''),
          },
          data: dates
            .map((d, i) => {
              const n = byDate.get(d)?.length ?? 0;
              return n ? [i, 1.5, n] : null;
            })
            .filter(Boolean),
        },
      ],
    };
  }, [dates, current, previous, actions, name, range, highlight]);
  return <Chart option={option} height={300} ariaLabel={`${name}与营销动作趋势`} />;
}

function FunnelCard({ funnel, title }: { funnel: FunnelSeries; title: string }) {
  const steps = funnel.steps;
  const vals = steps.map((s) => s.current);
  const filled = vals.filter((v) => v != null);
  const top = filled.length >= 2 ? filled[0] : null;
  const last = filled.length >= 2 ? filled[filled.length - 1] : null;
  const conv = vals.map((v, i) => {
    if (v == null) return '—';
    if (i === 0) return v > 0 ? '100%' : '—';
    const previous = vals[i - 1];
    return previous != null && previous > 0 ? `${((v / previous) * 100).toFixed(1)}%` : '—';
  });
  const option = useMemo(
    () =>
      hBarOption(
        steps.map((s) => s.name),
        vals,
        {
          prev: steps.some((s) => s.previous != null) ? steps.map((s) => s.previous) : undefined,
          left: 170,
          label: (v) => (v == null ? '无数据' : fmt(v)),
        },
      ),
    [steps, vals],
  );
  const missing = vals.filter((v) => v == null).length;
  return (
    <Card
      title={title}
      wide
      right={
        <>
          {top != null && last != null && top > 0 && (
            <span>首步 → 最后有数一步 {((last / top) * 100).toFixed(2)}%</span>
          )}
          {missing > 0 && (
            <span className={`${styles.pill} ${styles.pillMiss}`}>{missing} 步无数据</span>
          )}
        </>
      }
    >
      <Chart option={option} height={steps.length * 34 + 30} ariaLabel={title} />
      <MiniTable
        rows={steps.map((s, i) => ({ ...s, conv: conv[i] }))}
        rowKey="key"
        columns={[
          { title: '步骤', dataIndex: 'name' },
          {
            title: '本期',
            dataIndex: 'current',
            align: 'right',
            render: (v: number | null) =>
              v == null ? (
                <span className={`${styles.pill} ${styles.pillMiss}`}>无数据</span>
              ) : (
                fmt(v)
              ),
          },
          {
            title: '上期',
            dataIndex: 'previous',
            align: 'right',
            render: (v: number | null) => fmt(v),
          },
          {
            title: '环比',
            align: 'right',
            render: (_: unknown, r) => <Delta a={r.current} b={r.previous} />,
          },
          { title: '步转化', dataIndex: 'conv', align: 'right' },
        ]}
      />
      {funnel.note && (
        <div className={styles.note} style={{ marginTop: 8 }}>
          {funnel.note}
        </div>
      )}
    </Card>
  );
}

function FeedbackCard({ feedback, title }: { feedback: FeedbackFile; title: string }) {
  return (
    <Card
      title={title}
      right={
        feedback.status === 'pending' ? (
          <span className={`${styles.pill} ${styles.pillWarn}`}>待接入</span>
        ) : undefined
      }
    >
      {feedback.items.length === 0 ? (
        <div className={styles.empty}>还没有反馈数据。{feedback.note}</div>
      ) : (
        <div className={styles.feedbackList}>
          {feedback.items.map((f, i) => (
            <div className={styles.feedbackItem} key={`${f.date}-${i}`}>
              <div className={styles.feedbackMeta}>
                <span>{f.date}</span>
                <span>{f.kind}</span>
                {f.source && <span>{f.source}</span>}
              </div>
              {f.url ? (
                <a href={f.url} target="_blank" rel="noreferrer">
                  {f.text}
                </a>
              ) : (
                f.text
              )}
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function EventsHealthCard({ health }: { health: EventsHealthFile }) {
  return (
    <Card
      title="埋点健康"
      right={
        <span>
          目标：{health.target} · 审计 {health.audited_at}
        </span>
      }
    >
      <MiniTable
        rows={health.events.map(([e, sink, status]) => ({ e, sink, status }))}
        rowKey="e"
        columns={[
          {
            title: '事件',
            dataIndex: 'e',
            render: (v: string) => <span className={styles.code}>{v}</span>,
          },
          { title: '当前去向', dataIndex: 'sink' },
          { title: '状态', dataIndex: 'status', render: (v: string) => <Pill status={v} /> },
        ]}
      />
      {health.schema && (
        <div className={styles.note} style={{ marginTop: 8 }}>
          {health.schema}
        </div>
      )}
    </Card>
  );
}

/* ---------- 网站视图 ---------- */
const PRODUCT_FIELDS = [
  ['signups', '注册', C.s1],
  ['first_generations', '首次生成', C.s3],
  ['purchases', '购买', C.s2],
] as const;

function WebView({
  bundle,
  actions,
  projectKey,
  range,
  pickedDay,
  onPick,
}: {
  bundle: WebBundle;
  actions: MarketingAction[];
  projectKey: ProjectKey;
  range: RangeDays;
  pickedDay: string | null;
  onPick: (d: string | null) => void;
}) {
  const [detailsOpen, setDetailsOpen] = useState(false);
  const oa = bundle.oaDaily.rows;
  const gsc = bundle.gscDaily.rows;
  const product = bundle.productDaily.rows;
  const end = webEnd(bundle);
  const gscEnd = latestDate(gsc) ?? end;
  // 单日区块看的那一天：顶部日期选择器或热力图点选；没选就是最新一天。
  const day = pickedDay ?? end;
  const gscMissing = day > gscEnd ? `GSC 只到 ${short(gscEnd)}` : '这天没有这项数据';
  const dates90 = dateRange(addDays(end, -89), end);
  const datesPrev = dateRange(addDays(end, -179), addDays(end, -90));

  const cur = rowsIn(oa, end, range);
  const prev = rowsIn(oa, end, range, range);
  const gCur = rowsIn(gsc, gscEnd, range);
  const gPrev = rowsIn(gsc, gscEnd, range, range);
  const pCur = rowsIn(product, end, range);
  const pPrev = rowsIn(product, end, range, range);

  const sessionCur = summarizeSessionWindow(cur, dateRange(addDays(end, 1 - range), end));
  const sessionPrev = summarizeSessionWindow(
    prev,
    dateRange(addDays(end, 1 - range * 2), addDays(end, -range)),
  );
  const ctr = (rows: DailyRow[]) => {
    const c = sum(rows, 'clicks');
    const i = sum(rows, 'impressions');
    return i && c != null ? (c / i) * 100 : null;
  };

  const spark = (rows: DailyRow[], field: string) =>
    seriesFor(rows, dateRange(addDays(end, -13), end), field);
  const visitors90 = seriesFor(oa, dates90, 'visitors');
  const visitorsPrev90 = seriesFor(oa, datesPrev, 'visitors');
  const dates30 = dateRange(addDays(end, -29), end);
  const gDates30 = dateRange(addDays(gscEnd, -29), gscEnd);

  const bd = bundle.oaBreakdowns;
  const sessionNote = sessionLayeringNote(bd.sessionLayering, end);
  const incompleteSessions = sessionCur.completeDays < sessionCur.expectedDays;
  const sourceName = (s: { referrer_domain: string; utm_source: string }) =>
    s.referrer_domain || (s.utm_source ? `utm:${s.utm_source}` : '(direct)');
  const deviceAgg = useMemo(() => {
    const m = new Map<string, number>();
    bd.devices.forEach((d) => m.set(d.device_type, (m.get(d.device_type) ?? 0) + d.visitors));
    const total = [...m.values()].reduce((a, b) => a + b, 0);
    return [...m.entries()]
      .map(([k, v]) => ({ name: k, value: total ? Math.round((v / total) * 100) : 0 }))
      .sort((a, b) => b.value - a.value);
  }, [bd.devices]);

  const engOption = useMemo(
    () =>
      lineOption(
        dates30,
        [
          {
            name: '参与率 %',
            data: seriesFor(oa, dates30, 'engaged_sessions').map((e, i) => {
              const s = seriesFor(oa, dates30, 'sessions')[i];
              return e != null && s ? Math.round((e / s) * 1000) / 10 : null;
            }),
            color: C.s1,
          },
          {
            name: '跳出率 %',
            data: seriesFor(oa, dates30, 'bounced_sessions').map((b, i) => {
              const s = seriesFor(oa, dates30, 'sessions')[i];
              return b != null && s ? Math.round((b / s) * 1000) / 10 : null;
            }),
            color: C.s2,
          },
        ],
        { yMin: 0, yMax: 100 },
      ),
    [oa, dates30],
  );

  // 空状态文案跟着接口状态走：'pending' 是还没建，'ready_pending_deploy' 是建好了等部署。
  const productPending =
    bundle.productDaily.status === 'ready_pending_deploy' ? '接口已就绪，等部署' : '导出接口待建';
  const productOption = useMemo(
    () =>
      stackedBarOption(
        dates30,
        PRODUCT_FIELDS.map(([f, n, c]) => ({
          name: n,
          data: seriesFor(product, dates30, f),
          color: c,
        })),
      ),
    [product, dates30],
  );
  const revenueOption = useMemo(
    () =>
      stackedBarOption(dates30, [
        { name: '收入 US$', data: seriesFor(product, dates30, 'revenue_usd'), color: C.s1 },
      ]),
    [product, dates30],
  );

  const kpis = (
    <div className={styles.kpis}>
      <Kpi
        label={`近 ${range} 天访客`}
        value={fmt(sum(cur, 'visitors'))}
        delta={cmp(cur, prev, 'visitors', range)}
      />
      <Kpi
        label={`近 ${range} 天 PV`}
        value={fmt(sum(cur, 'pageviews'))}
        delta={cmp(cur, prev, 'pageviews', range)}
        spark={spark(oa, 'pageviews')}
      />
      <Kpi
        label="会话数"
        value={fmt(sessionCur.sessions)}
        delta={pct(sessionCur.sessions, sessionPrev.sessions)}
        suffix={sessionCur.sessions == null ? '区间会话数据不完整' : ''}
      />
      <Kpi
        label="参与率"
        value={pctText(sessionCur.engagedRate)}
        delta={pct(sessionCur.engagedRate, sessionPrev.engagedRate)}
        suffix={sessionCur.engagedRate == null && incompleteSessions ? '区间会话数据不完整' : ''}
      />
      <Kpi
        label="跳出率"
        value={pctText(sessionCur.bounceRate)}
        delta={pct(sessionCur.bounceRate, sessionPrev.bounceRate)}
        suffix={sessionCur.bounceRate == null && incompleteSessions ? '区间会话数据不完整' : ''}
      />
      <Kpi
        label="平均活跃时长"
        value={secText(
          sessionCur.avgActiveDurationMs == null ? null : sessionCur.avgActiveDurationMs / 1000,
        )}
        delta={pct(sessionCur.avgActiveDurationMs, sessionPrev.avgActiveDurationMs)}
        suffix={sessionCur.avgActiveDurationMs == null ? '区间会话数据不完整' : ''}
      />
      <Kpi
        label="GSC 点击"
        value={fmt(sum(gCur, 'clicks'))}
        delta={cmp(gCur, gPrev, 'clicks', range)}
        spark={seriesFor(gsc, dateRange(addDays(gscEnd, -13), gscEnd), 'clicks')}
      />
      <Kpi
        label="GSC 展示"
        value={fmt(sum(gCur, 'impressions'))}
        delta={cmp(gCur, gPrev, 'impressions', range)}
      />
      <Kpi
        label="GSC CTR"
        value={ctr(gCur) == null ? '—' : `${ctr(gCur)!.toFixed(2)}%`}
        delta={covered(gPrev, 'clicks', range) ? pct(ctr(gCur), ctr(gPrev)) : null}
      />
      <Kpi
        label="平均排名"
        value={fmt(avg(gCur, 'position'), 1)}
        delta={
          covered(gPrev, 'position', range)
            ? pct(avg(gPrev, 'position'), avg(gCur, 'position'))
            : null
        }
        suffix="（越低越好）"
      />
      <Kpi
        label="注册"
        value={fmt(sum(pCur, 'signups'))}
        delta={cmp(pCur, pPrev, 'signups', range)}
        suffix={product.length ? '' : productPending}
      />
      <Kpi
        label="首次生成"
        value={fmt(sum(pCur, 'first_generations'))}
        delta={cmp(pCur, pPrev, 'first_generations', range)}
        suffix={product.length ? '' : productPending}
      />
      <Kpi
        label="购买"
        value={fmt(sum(pCur, 'purchases'))}
        delta={cmp(pCur, pPrev, 'purchases', range)}
        suffix={product.length ? '' : productPending}
      />
      <Kpi
        label="收入 US$"
        value={fmt(sum(pCur, 'revenue_usd'))}
        delta={cmp(pCur, pPrev, 'revenue_usd', range)}
        suffix={product.length ? '' : productPending}
      />
    </div>
  );

  return (
    <>
      {/* 「回到最新」只放顶部那一处：固定条一直可见，这里再放一个纯属重复，还会把标题挤成两行。 */}
      <SectionTitle
        title={`单日 · ${day} ${weekday(day)}`}
        hint={`跟顶部「单日」走 · vs 前一天 / 上周同日 · 也可以点下面热力图的格子切换${day === end ? ' · 当前是最新一天' : ''}`}
      />
      {sessionNote && <div className={styles.note}>{sessionNote}</div>}
      <div className={styles.kpis}>
        <DayKpi rows={oa} day={day} get="visitors" label="访客" />
        <DayKpi rows={oa} day={day} get="pageviews" label="PV" />
        <DayKpi rows={oa} day={day} get="sessions" label="会话数" spark={false} />
        <DayKpi
          rows={oa}
          day={day}
          get={G.engaged}
          label="参与率"
          format={(v) => pctText(v)}
          spark={false}
        />
        <DayKpi
          rows={oa}
          day={day}
          get={G.bounce}
          label="跳出率"
          format={(v) => pctText(v)}
          spark={false}
        />
        <DayKpi
          rows={oa}
          day={day}
          get={G.active}
          label="平均活跃时长"
          format={secText}
          spark={false}
        />
        <DayKpi rows={gsc} day={day} get="clicks" label="GSC 点击" missing={gscMissing} />
        <DayKpi
          rows={gsc}
          day={day}
          get="impressions"
          label="GSC 展示"
          spark={false}
          missing={gscMissing}
        />
        <DayKpi
          rows={gsc}
          day={day}
          get={G.ctr}
          label="GSC CTR"
          format={(v) => pctText(v, 2)}
          spark={false}
          missing={gscMissing}
        />
        <DayKpi
          rows={gsc}
          day={day}
          get="position"
          label="平均排名"
          format={(v) => fmt(v, 1)}
          invert
          spark={false}
          missing={gscMissing}
        />
        <DayKpi rows={product} day={day} get="signups" label="注册" />
        <DayKpi rows={product} day={day} get="first_generations" label="首次生成" spark={false} />
        <DayKpi rows={product} day={day} get="purchases" label="购买" spark={false} />
        <DayKpi
          rows={product}
          day={day}
          get="revenue_usd"
          label="收入 US$"
          format={(v) => fmt(v, 2)}
          spark={false}
        />
      </div>

      <SectionTitle
        title="总览"
        hint={`跟顶部「区间」走 · 近 ${range} 天，对比上一个 ${range} 天 · Open Analytics 数据到 ${end}，GSC 到 ${gscEnd}（滞后约 3 天）`}
      />
      {incompleteSessions && (
        <div className={styles.note}>
          会话指标完整日 {sessionCur.completeDays}/{sessionCur.expectedDays}；缺失指标显示
          —，不计算缺失区间的环比。
        </div>
      )}
      {kpis}
      <ActionsBlock
        actions={actions}
        rows={oa}
        field="visitors"
        metricLabel="访客"
        projectKey={projectKey}
        end={end}
        pickedDay={pickedDay}
        onPick={onPick}
      />
      <details
        open={detailsOpen}
        onToggle={(event) => setDetailsOpen(event.currentTarget.open)}
        style={{ marginTop: 22 }}
      >
        <summary
          style={{ cursor: 'pointer', fontSize: 13, color: 'var(--ym-muted)', padding: '12px 0' }}
        >
          趋势、漏斗与来源明细
        </summary>
        {detailsOpen ? (
          <>
            <SectionTitle
              title="趋势"
              hint="近 90 天，滑块初始范围跟顶部「区间」走 · 底部轨道是营销动作，绿色虚线是发布 / 上线节点，橙色实线是选中的单日"
            />
            <Card
              title="每日访客 × 营销动作"
              right={<span className={`${styles.badge} ${styles.badgeOa}`}>Open Analytics</span>}
            >
              <TrendWithActions
                dates={dates90}
                current={visitors90}
                previous={visitorsPrev90}
                actions={actions}
                name="访客"
                range={range}
                highlight={pickedDay}
              />
            </Card>
            <div className={styles.grid2} style={{ marginTop: 12 }}>
              <Card
                title="GSC 点击 / 展示 · 近 30 天"
                right={<span className={`${styles.badge} ${styles.badgeSeo}`}>Search Console</span>}
              >
                <Chart
                  option={twoGridOption(
                    gDates30,
                    seriesFor(gsc, gDates30, 'clicks'),
                    seriesFor(gsc, gDates30, 'impressions'),
                    '点击',
                    '展示',
                  )}
                  height={230}
                />
              </Card>
              <Card
                title="参与率 / 跳出率 · 近 30 天"
                right={<span className={`${styles.badge} ${styles.badgeOa}`}>Open Analytics</span>}
              >
                {bundle.oaDaily.rows.some((r) => r.sessions != null) ? (
                  <Chart option={engOption} height={180} />
                ) : (
                  <div className={styles.empty}>会话指标从下一次拉取开始记录。</div>
                )}
              </Card>
              <Card
                title="注册 / 首次生成 / 购买 · 每日"
                right={<span className={`${styles.badge} ${styles.badgeApp}`}>产品导出 API</span>}
              >
                {product.length ? (
                  <Chart option={productOption} height={180} />
                ) : (
                  <div className={styles.empty}>{bundle.productDaily.note}</div>
                )}
              </Card>
              <Card
                title="收入 US$ · 每日"
                right={<span className={`${styles.badge} ${styles.badgeApp}`}>产品导出 API</span>}
              >
                {product.length ? (
                  <Chart option={revenueOption} height={180} />
                ) : (
                  <div className={styles.empty}>导出接口上线后自动出现。</div>
                )}
              </Card>
            </div>

            <SectionTitle
              title={bundle.funnel.funnel_name ?? '转化漏斗'}
              hint={
                bundle.funnel.note ??
                `近 30 天 · 转化窗口 ${bundle.funnel.window_days ?? 7} 天 · 访客去重`
              }
            />
            <div className={styles.grid2}>
              <FunnelCard funnel={bundle.funnel} title={bundle.funnel.funnel_name ?? '页面漏斗'} />
              {bundle.funnel.alternatives?.map((funnel) => (
                <FunnelCard
                  key={funnel.funnel_id ?? funnel.funnel_name}
                  funnel={funnel}
                  title={funnel.funnel_name ?? '页面漏斗'}
                />
              ))}
            </div>

            <SectionTitle
              title="流量来源与页面"
              hint={bd.window ? `${bd.window.from} → ${bd.window.to}` : '暂无拆分快照'}
            />
            <div className={styles.grid3}>
              <Card
                title="Top 来源"
                right={<span className={`${styles.badge} ${styles.badgeOa}`}>OA</span>}
              >
                {bd.sources.length ? (
                  <Chart
                    option={hBarOption(
                      bd.sources.map(sourceName),
                      bd.sources.map((s) => s.visitors),
                      { left: 120 },
                    )}
                    height={bd.sources.length * 26 + 20}
                  />
                ) : (
                  <div className={styles.empty}>暂无来源数据。{bd.note}</div>
                )}
              </Card>
              <Card title="设备类型 %" right={<span>按访客</span>}>
                {deviceAgg.length ? (
                  <Chart
                    option={hBarOption(
                      deviceAgg.map((d) => d.name),
                      deviceAgg.map((d) => d.value),
                      { left: 70, label: (v) => `${v ?? 0}%` },
                    )}
                    height={deviceAgg.length * 30 + 20}
                  />
                ) : (
                  <div className={styles.empty}>暂无设备数据</div>
                )}
                <MiniTable
                  rows={bd.devices.slice(0, 6).map((d, i) => ({ ...d, k: i }))}
                  rowKey="k"
                  columns={[
                    { title: '设备', dataIndex: 'device_type' },
                    { title: '浏览器', dataIndex: 'browser' },
                    { title: '系统', dataIndex: 'os' },
                    { title: '访客', dataIndex: 'visitors', align: 'right' },
                  ]}
                />
              </Card>
              <Card title="国家分布">
                {bd.countries.length ? (
                  <Chart
                    option={hBarOption(
                      bd.countries.map((c) => c.country),
                      bd.countries.map((c) => c.visitors),
                      { left: 60 },
                    )}
                    height={bd.countries.length * 26 + 20}
                  />
                ) : (
                  <div className={styles.empty}>
                    自托管 Open Analytics 尚未配置 GeoIP，国家字段为空；配置后自动出现。
                  </div>
                )}
              </Card>
              <Card title="Top 页面" wide right={<span>PV · 访客 · 跳出率</span>}>
                <MiniTable
                  rows={bd.pages}
                  rowKey="page_path"
                  columns={[
                    {
                      title: '路径',
                      dataIndex: 'page_path',
                      render: (v: string) => <span className={styles.code}>{v}</span>,
                    },
                    {
                      title: 'PV',
                      dataIndex: 'views',
                      align: 'right',
                      render: (v: number) => fmt(v),
                    },
                    {
                      title: '访客',
                      dataIndex: 'visitors',
                      align: 'right',
                      render: (v: number) => fmt(v),
                    },
                    {
                      title: '跳出率',
                      dataIndex: 'bounce_rate',
                      align: 'right',
                      render: (v: number | null) => (v == null ? '—' : `${(v * 100).toFixed(0)}%`),
                    },
                  ]}
                />
              </Card>
              <Card
                title="GSC Top 查询词"
                wide
                right={
                  <span>
                    {bundle.gscTop.window.from} → {bundle.gscTop.window.to}
                  </span>
                }
              >
                <MiniTable
                  rows={bundle.gscTop.queries}
                  rowKey="query"
                  columns={[
                    { title: '查询词', dataIndex: 'query' },
                    { title: '点击', dataIndex: 'clicks', align: 'right' },
                    {
                      title: '展示',
                      dataIndex: 'impressions',
                      align: 'right',
                      render: (v: number) => fmt(v),
                    },
                    {
                      title: 'CTR',
                      dataIndex: 'ctr',
                      align: 'right',
                      render: (v: number) => `${(v * 100).toFixed(1)}%`,
                    },
                    { title: '平均位置', dataIndex: 'position', align: 'right' },
                  ]}
                />
              </Card>
              <Card title="GSC Top 页面" wide>
                <MiniTable
                  rows={bundle.gscTop.pages}
                  rowKey="page"
                  columns={[
                    {
                      title: '页面',
                      dataIndex: 'page',
                      render: (v: string) => (
                        <span className={styles.code}>
                          {v.replace(/^https?:\/\/[^/]+/, '') || '/'}
                        </span>
                      ),
                    },
                    { title: '点击', dataIndex: 'clicks', align: 'right' },
                    {
                      title: '展示',
                      dataIndex: 'impressions',
                      align: 'right',
                      render: (v: number) => fmt(v),
                    },
                    {
                      title: 'CTR',
                      dataIndex: 'ctr',
                      align: 'right',
                      render: (v: number) => `${(v * 100).toFixed(1)}%`,
                    },
                    { title: '平均位置', dataIndex: 'position', align: 'right' },
                  ]}
                />
              </Card>
            </div>

            {bundle.growthLoop && (
              <>
                <SectionTitle
                  title="社媒单帖归因与闭环优化"
                  hint={`最近同步 ${bundle.growthLoop.todayBjt} · T+7 四象限打分自动反哺草稿选题权重`}
                >
                  <a
                    href={bundle.growthLoop.detailDocHref || '/docs/yihuimind'}
                    style={{
                      marginLeft: 'auto',
                      fontSize: 12,
                      color: C.s1,
                      textDecoration: 'none',
                    }}
                  >
                    查看详情文档 →
                  </a>
                </SectionTitle>
                <div className={styles.grid2}>
                  <Card
                    title="UTM 精确带量榜 · Top 10"
                    right={
                      <span className={`${styles.badge} ${styles.badgeOa}`}>Open Analytics</span>
                    }
                  >
                    <MiniTable
                      rows={bundle.growthLoop.utms
                        .slice(0, 10)
                        .map((u, i) => ({ ...u, k: `${u.utmSource}-${u.utmCampaign}-${i}` }))}
                      rowKey="k"
                      columns={[
                        {
                          title: 'utm_source',
                          dataIndex: 'utmSource',
                          render: (v: string) => <span className={styles.code}>{v || '—'}</span>,
                        },
                        {
                          title: 'utm_campaign',
                          dataIndex: 'utmCampaign',
                          render: (v: string) => (
                            <span className={styles.code}>{v || '(仅来源)'}</span>
                          ),
                        },
                        {
                          title: '7日 UV',
                          dataIndex: 'visitors7d',
                          align: 'right',
                          render: (v: number) => fmt(v),
                        },
                        {
                          title: '30日 UV',
                          dataIndex: 'visitors30d',
                          align: 'right',
                          render: (v: number) => fmt(v),
                        },
                        {
                          title: '30日 PV',
                          dataIndex: 'views30d',
                          align: 'right',
                          render: (v: number) => fmt(v),
                        },
                      ]}
                    />
                  </Card>
                  <Card
                    title="已发帖四象限打分 · Top 10"
                    right={
                      <span>
                        放大 {bundle.growthLoop.verdictCounts.scale} · 重测{' '}
                        {bundle.growthLoop.verdictCounts.iterate} · 观察{' '}
                        {bundle.growthLoop.verdictCounts.observing}
                      </span>
                    }
                  >
                    <MiniTable
                      rows={bundle.growthLoop.evaluatedPosts.slice(0, 10)}
                      rowKey="key"
                      columns={[
                        { title: '日期', dataIndex: 'date', render: (v: string) => short(v) },
                        { title: '渠道', dataIndex: 'platform' },
                        {
                          title: '帖子',
                          dataIndex: 'title',
                          render: (v: string, r) =>
                            r.url ? (
                              <a
                                href={r.url}
                                target="_blank"
                                rel="noreferrer"
                                style={{ color: C.ink }}
                              >
                                {v.slice(0, 24)}
                              </a>
                            ) : (
                              <span>{v.slice(0, 24)}</span>
                            ),
                        },
                        {
                          title: '浏览',
                          dataIndex: 'views',
                          align: 'right',
                          render: (v: number | null) => fmt(v),
                        },
                        {
                          title: 'UTM UV',
                          dataIndex: 'utmVisitors30d',
                          align: 'right',
                          render: (v: number) => fmt(v),
                        },
                        { title: '判定', dataIndex: 'verdict' },
                      ]}
                    />
                  </Card>
                  <Card
                    title="待拍板增长优化动作池"
                    wide
                    right={
                      <a
                        href={bundle.growthLoop.detailDocHref}
                        style={{ color: C.s1, textDecoration: 'none' }}
                      >
                        打开项目完整归因专页 →
                      </a>
                    }
                  >
                    <MiniTable
                      rows={bundle.growthLoop.optimizationActions}
                      rowKey="actionId"
                      columns={[
                        { title: '优先级', dataIndex: 'priority' },
                        { title: '维度', dataIndex: 'category' },
                        {
                          title: '优化动作与建议方案',
                          dataIndex: 'title',
                          render: (v: string, r) => (
                            <div>
                              <div style={{ fontWeight: 600 }}>{v}</div>
                              <div style={{ color: C.txt, fontSize: 11.5 }}>{r.prescription}</div>
                            </div>
                          ),
                        },
                        { title: '触发数据证据', dataIndex: 'evidence' },
                        { title: '状态', dataIndex: 'humanStatus' },
                        { title: '复盘日', dataIndex: 'judgeOn', render: (v: string) => short(v) },
                      ]}
                    />
                  </Card>
                </div>
              </>
            )}
          </>
        ) : null}
      </details>
      <SectionTitle title="真实反馈与埋点健康" />
      <div className={styles.grid2}>
        <FeedbackCard feedback={bundle.feedback} title="真实反馈" />
        <EventsHealthCard health={bundle.eventsHealth} />
      </div>
    </>
  );
}

/* ---------- 顶层 ---------- */
function freshnessBadges(sources: Record<string, SourceState>) {
  const cls: Record<string, string> = {
    'oa-daily': styles.badgeOa,
    'oa-sessions': styles.badgeOa,
    'gsc-daily': styles.badgeSeo,
    'product-daily': styles.badgeApp,
  };
  const names: Record<string, string> = {
    'oa-daily': 'Open Analytics',
    'oa-sessions': '会话数据',
    'gsc-daily': 'Search Console / GSC',
    'product-daily': '产品导出 API',
  };
  return Object.entries(sources)
    .filter(([k]) => names[k])
    .map(([k, s]) => (
      <span
        className={`${styles.badge} ${s.coveredThrough && !(k === 'oa-sessions' && s.warning) ? cls[k] : styles.badgeStale}`}
        key={k}
        title={s.via}
      >
        {names[k]} · {s.coveredThrough ? `数据到 ${s.coveredThrough.slice(5)}` : '待接入'}
        {s.warning ? ` · ${s.warning}` : ''}
      </span>
    ));
}

export function ProjectDashboard({ data: initialData }: { data: DashboardData }) {
  const [data, setData] = useState(initialData);
  const [loadError, setLoadError] = useState('');
  useEffect(() => {
    const update = async () => {
      if (document.hidden) return;
      try {
        const response = await fetch('/api/dashboard', { cache: 'no-store' });
        if (!response.ok) throw new Error();
        setData(await response.json());
        setLoadError('');
      } catch {
        setLoadError('指标刷新失败，显示上次成功结果');
      }
    };
    const timer = window.setInterval(() => void update(), 5000);
    return () => window.clearInterval(timer);
  }, []);
  const defaultProjectKey = PROJECTS[0]?.key ?? Object.keys(initialData.web)[0] ?? '';
  const [project, setProject] = useState<ProjectKey>(defaultProjectKey);
  const [range, setRange] = useState<RangeDays>(30);
  const [pickedDay, setPickedDay] = useState<string | null>(null);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (PROJECTS.some((item) => item.key === params.get('project')))
        setProject(params.get('project') as ProjectKey);
      if ([7, 30, 90].includes(Number(params.get('range'))))
        setRange(Number(params.get('range')) as RangeDays);
      if (params.has('project') || params.has('range')) return;
      const saved = window.localStorage.getItem('yihuimind-dashboard-state');
      if (saved) {
        const s = JSON.parse(saved);
        if (PROJECTS.some((p) => p.key === s.project)) setProject(s.project);
        if (s.range === 7 || s.range === 30 || s.range === 90) setRange(s.range);
      }
    } catch {
      /* ignore */
    }
  }, []);
  useEffect(() => {
    try {
      window.localStorage.setItem('yihuimind-dashboard-state', JSON.stringify({ project, range }));
      const params = new URLSearchParams(window.location.search);
      params.set('project', project);
      params.set('range', String(range));
      window.history.replaceState(null, '', `${window.location.pathname}?${params}`);
    } catch {
      /* ignore */
    }
  }, [project, range]);

  const sources = (data.manifest.sources[project] ?? {}) as Record<string, SourceState>;
  const actions = data.actions[project] ?? [];

  // 顶部日期选择器：可选日期 = 当前视图各来源出现过的日子；默认「最新一天」和视图内的 end 一致。
  const webBundle = data.web[project] ?? Object.values(data.web)[0];
  const { dayDates, latestDay } = useMemo(() => {
    if (!webBundle) return { dayDates: [] as string[], latestDay: '' };
    const groups = [webBundle.oaDaily.rows, webBundle.gscDaily.rows, webBundle.productDaily.rows];
    return {
      dayDates: [...new Set(groups.flat().map((r) => r.date))].sort(),
      latestDay: webEnd(webBundle),
    };
  }, [webBundle]);

  if (!webBundle) {
    return (
      <div className={styles.root}>
        <div className={styles.empty}>尚未在 yihuimind.config.ts 中配置追踪项目。</div>
      </div>
    );
  }

  return (
    <div className={styles.root}>
      <div className={styles.stickyBar}>
        <div className={styles.topbar}>
          <div className={styles.tabs} role="tablist" aria-label="项目">
            {PROJECTS.map((p) => (
              <button
                type="button"
                role="tab"
                aria-selected={project === p.key}
                className={project === p.key ? styles.on : ''}
                key={p.key}
                onClick={() => {
                  setProject(p.key);
                  setPickedDay(null);
                }}
              >
                {p.logo ? (
                  <img className={styles.logo} src={p.logo} alt="" width={16} height={16} />
                ) : null}
                {p.label}
              </button>
            ))}
          </div>
          <div className={styles.ctl}>
            <span className={styles.ctlLabel}>区间</span>
            <div className={styles.tabs} role="tablist" aria-label="时间区间">
              {([7, 30, 90] as RangeDays[]).map((r) => (
                <button
                  type="button"
                  role="tab"
                  aria-selected={range === r}
                  className={range === r ? styles.on : ''}
                  key={r}
                  onClick={() => setRange(r)}
                >
                  近 {r} 天
                </button>
              ))}
            </div>
          </div>
          <DayPicker day={pickedDay} latest={latestDay} dates={dayDates} onPick={setPickedDay} />
          <div className={styles.spacer} />
          <div className={styles.fresh}>
            {freshnessBadges(sources)}
            <span className={`${styles.badge} ${styles.badgeAct}`}>
              营销动作 {actions.length} 条
            </span>
          </div>
        </div>
        {/* 完整时区口径放 title：固定条要矮，这行占两行就把首屏图表挤下去了。 */}
        <div className={styles.note} title={data.manifest.timezone_note}>
          「区间」管总览 / 趋势 / 漏斗 /
          拆分，「单日」只管最上面那一块，两者各管各的，不是二选一。采集落库后自动更新；时区口径以来源徽章为准。
        </div>
      </div>
      {loadError ? <p role="alert">{loadError}</p> : null}
      <WebView
        bundle={webBundle}
        actions={actions}
        projectKey={project}
        range={range}
        pickedDay={pickedDay}
        onPick={setPickedDay}
      />
    </div>
  );
}
