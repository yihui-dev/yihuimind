'use client';

import { useEffect, useRef, useState } from 'react';

import { loadECharts, type EChartsType } from '@/components/echarts-chart';

type Option = Record<string, unknown>;

/**
 * 看板专用 ECharts 容器：接收对象 option（不是字符串），支持点击回调，容器尺寸随父级变化。
 * 复用 echarts-chart.tsx 的脚本加载器，页面内所有图表共享一次 ECharts 加载。
 */
export function Chart({
  option,
  height = 220,
  onClick,
  ariaLabel,
}: {
  option: Option;
  height?: number;
  onClick?: (params: Record<string, unknown>) => void;
  ariaLabel?: string;
}) {
  const elementRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<EChartsType | null>(null);
  const clickRef = useRef(onClick);
  clickRef.current = onClick;
  const [error, setError] = useState<string>();

  useEffect(() => {
    let cancelled = false;
    let observer: ResizeObserver | undefined;

    loadECharts()
      .then((echarts) => {
        if (cancelled || !elementRef.current) return;
        if (!chartRef.current) {
          chartRef.current = echarts.init(elementRef.current, undefined, { renderer: 'svg' });
          chartRef.current.on('click', (params) => clickRef.current?.(params));
          observer = new ResizeObserver(() => chartRef.current?.resize());
          observer.observe(elementRef.current);
        }
        chartRef.current.setOption({ animation: false, ...option }, true);
        setError(undefined);
      })
      .catch((cause: unknown) => setError(cause instanceof Error ? cause.message : '图表加载失败'));

    return () => {
      cancelled = true;
      observer?.disconnect();
    };
  }, [option]);

  useEffect(
    () => () => {
      chartRef.current?.dispose();
      chartRef.current = null;
    },
    [],
  );

  if (error)
    return (
      <div className="echarts-error" role="alert">
        {error}
      </div>
    );
  return (
    <div
      ref={elementRef}
      role="img"
      aria-label={ariaLabel ?? '数据图表'}
      style={{ width: '100%', height }}
    />
  );
}
