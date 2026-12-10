'use client';

import { Tooltip } from 'antd';
import { useMemo } from 'react';

import { channelMeta, type MarketingAction } from '@/lib/marketing-actions';

import styles from './project-dashboard.module.css';

/**
 * GitHub 风格的营销动作日历。
 *
 * 自己画而不是用组件库，有两个原因：
 * 1. ECharts 的 calendar 坐标系会把格子拉伸去填满容器宽度，得到的是一排长条
 *    而不是方块，weekday 标签也会挤在一起。
 * 2. @uiw/react-heat-map 画得对，但它的 Rect 内部读 `props.key`，React 19 每次
 *    渲染都会报 "`key` is not a prop"，从外部传什么都消不掉。
 *
 * 网格本身就是「周做列、星期做行」的一组 rect，加上月份和星期标签，
 * 八十行能写完，还省掉一个依赖。其余图表仍然用 ECharts。
 */

const CELL = 15;
const GAP = 3;
const STEP = CELL + GAP;
const LEFT_LABEL_W = 22;
const TOP_LABEL_H = 18;
const DAY_MS = 86_400_000;

/** 与看板其它蓝色系列同源；0 用中性灰而不是极浅蓝，空白日一眼可辨。 */
const EMPTY_COLOR = '#ececea';
const SCALE = ['#b7d3f6', '#5598e7', '#2a78d6', '#1c5cab'];
const colorFor = (count: number) =>
  count <= 0 ? EMPTY_COLOR : SCALE[Math.min(count, SCALE.length) - 1];

const MONTHS = [
  '1 月',
  '2 月',
  '3 月',
  '4 月',
  '5 月',
  '6 月',
  '7 月',
  '8 月',
  '9 月',
  '10 月',
  '11 月',
  '12 月',
];
/** 周一起始；只标单数行，七行都写字会挤成一团。 */
const WEEKDAYS = ['一', '', '三', '', '五', '', ''];

const toUtc = (iso: string) => new Date(`${iso}T00:00:00Z`);
const toIso = (d: Date) => d.toISOString().slice(0, 10);

/** 周一为一周第一天：把日期退回它所在周的周一。 */
function startOfWeek(date: Date): Date {
  const shifted = (date.getUTCDay() + 6) % 7;
  return new Date(date.getTime() - shifted * DAY_MS);
}

type Cell = { iso: string; col: number; row: number; count: number };

export function ActionHeatmap({
  actions,
  startDate,
  endDate,
  onPick,
  pickedDay,
}: {
  actions: MarketingAction[];
  /** 含首日，ISO。 */
  startDate: string;
  /** 含末日，ISO。 */
  endDate: string;
  onPick: (date: string | null) => void;
  pickedDay: string | null;
}) {
  const byDate = useMemo(() => {
    const map = new Map<string, MarketingAction[]>();
    for (const action of actions) {
      map.set(action.date, [...(map.get(action.date) ?? []), action]);
    }
    return map;
  }, [actions]);

  const { cells, monthTicks, weeks } = useMemo(() => {
    const first = startOfWeek(toUtc(startDate));
    const lastMs = toUtc(endDate).getTime();
    const list: Cell[] = [];
    const ticks: { col: number; label: string }[] = [];
    let seenMonth = '';

    for (let t = first.getTime(), i = 0; t <= lastMs; t += DAY_MS, i += 1) {
      const date = new Date(t);
      const iso = toIso(date);
      const col = Math.floor(i / 7);
      // 每个月第一次出现时，在它所在列的上方打一个月份标签。
      const month = iso.slice(0, 7);
      if (month !== seenMonth) {
        seenMonth = month;
        ticks.push({ col, label: MONTHS[date.getUTCMonth()] });
      }
      // 补齐到周一的那几天只占位，不画格子。
      if (iso < startDate) continue;
      list.push({ iso, col, row: i % 7, count: byDate.get(iso)?.length ?? 0 });
    }
    const weekCount = list.length ? Math.max(...list.map((c) => c.col)) + 1 : 0;
    return { cells: list, monthTicks: ticks, weeks: weekCount };
  }, [startDate, endDate, byDate]);

  const width = LEFT_LABEL_W + weeks * STEP;
  const height = TOP_LABEL_H + 7 * STEP;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`营销动作日历，${startDate} 至 ${endDate}`}
      style={{ maxWidth: '100%' }}
    >
      {monthTicks.map((tick) => (
        <text
          key={`${tick.col}-${tick.label}`}
          x={LEFT_LABEL_W + tick.col * STEP}
          y={11}
          fill="var(--ym-subtle)"
          fontSize={11}
        >
          {tick.label}
        </text>
      ))}

      {WEEKDAYS.map((label, row) =>
        label ? (
          <text
            key={label}
            x={0}
            y={TOP_LABEL_H + row * STEP + CELL - 3}
            fill="var(--ym-subtle)"
            fontSize={11}
          >
            {label}
          </text>
        ) : null,
      )}

      {cells.map((cell) => {
        const list = byDate.get(cell.iso) ?? [];
        const isPicked = pickedDay === cell.iso;
        const rect = (
          <rect
            className={styles.heatCell}
            x={LEFT_LABEL_W + cell.col * STEP}
            y={TOP_LABEL_H + cell.row * STEP}
            width={CELL}
            height={CELL}
            rx={3}
            fill={colorFor(cell.count)}
            stroke={isPicked ? 'var(--ym-ink)' : undefined}
            strokeWidth={isPicked ? 1.5 : undefined}
            style={{ cursor: list.length ? 'pointer' : 'default' }}
            onClick={() => onPick(isPicked || !list.length ? null : cell.iso)}
          />
        );
        if (!list.length) return <g key={cell.iso}>{rect}</g>;
        return (
          <Tooltip
            key={cell.iso}
            title={
              <span>
                <b>{cell.iso}</b> · {list.length} 条动作
                {list.map((action) => (
                  <span key={action.id} style={{ display: 'block' }}>
                    · {channelMeta(action.channel).label}：{action.title}
                  </span>
                ))}
              </span>
            }
          >
            {rect}
          </Tooltip>
        );
      })}
    </svg>
  );
}
