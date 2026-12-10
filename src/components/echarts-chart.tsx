'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

type EChartsOption = Record<string, unknown>;

export type EChartsType = {
  dispose: () => void;
  resize: () => void;
  setOption: (option: EChartsOption, notMerge?: boolean) => void;
  on: (event: string, handler: (params: Record<string, unknown>) => void) => void;
  off: (event: string) => void;
};

export type EChartsApi = {
  init: (
    element: HTMLDivElement,
    theme?: string,
    options?: { renderer?: 'svg' | 'canvas' },
  ) => EChartsType;
};

const ECHARTS_SCRIPT_URL = 'https://cdn.jsdelivr.net/npm/echarts@6.1.0/dist/echarts.min.js';
let echartsPromise: Promise<EChartsApi> | undefined;

export function loadECharts() {
  if (window.echarts) return Promise.resolve(window.echarts);
  if (echartsPromise) return echartsPromise;

  echartsPromise = new Promise<EChartsApi>((resolve, reject) => {
    const existing = document.querySelector<HTMLScriptElement>('script[data-yihuimind-echarts]');
    const script = existing ?? document.createElement('script');

    script.addEventListener(
      'load',
      () => {
        if (window.echarts) resolve(window.echarts);
        else reject(new Error('ECharts 加载完成但未初始化'));
      },
      { once: true },
    );
    script.addEventListener('error', () => reject(new Error('ECharts 脚本加载失败')), {
      once: true,
    });

    if (!existing) {
      script.src = ECHARTS_SCRIPT_URL;
      script.async = true;
      script.dataset.yihuimindEcharts = 'true';
      document.head.appendChild(script);
    }
  });

  return echartsPromise;
}

declare global {
  interface Window {
    echarts?: EChartsApi;
  }
}

type RangeSelector = {
  defaultDays: number;
  options: number[];
};

type FilterableOption = {
  [key: string]: unknown;
  rangeSelector?: RangeSelector;
};

function filterOptionByDays(source: string, days?: number): EChartsOption {
  const parsed = JSON.parse(source) as FilterableOption;
  const { rangeSelector: _rangeSelector, ...option } = parsed;
  if (!days) return option;

  const xAxes = Array.isArray(option.xAxis) ? option.xAxis : [option.xAxis];
  option.xAxis = xAxes.map((axis) => {
    if (!axis || typeof axis !== 'object' || !('data' in axis) || !Array.isArray(axis.data))
      return axis;
    return { ...axis, data: axis.data.slice(-days) };
  });

  const series = Array.isArray(option.series) ? option.series : [];
  option.series = series.map((item) => {
    if (!item || typeof item !== 'object' || !('data' in item) || !Array.isArray(item.data))
      return item;
    return { ...item, data: item.data.slice(-days) };
  });
  return option;
}

export function EChartsChart({ optionSource }: { optionSource: string }) {
  const chartElementRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<EChartsType | null>(null);
  const [error, setError] = useState<string>();
  const rangeSelector = useMemo(() => {
    try {
      return (JSON.parse(optionSource) as FilterableOption).rangeSelector;
    } catch {
      return undefined;
    }
  }, [optionSource]);
  const [selectedDays, setSelectedDays] = useState(rangeSelector?.defaultDays);

  useEffect(() => {
    setSelectedDays(rangeSelector?.defaultDays);
  }, [rangeSelector?.defaultDays, optionSource]);

  useEffect(() => {
    let cancelled = false;
    let resizeObserver: ResizeObserver | undefined;

    const renderChart = async () => {
      try {
        const option = filterOptionByDays(optionSource, selectedDays);
        const echarts = await loadECharts();
        if (cancelled || !chartElementRef.current) return;

        const chart = echarts.init(chartElementRef.current, undefined, { renderer: 'svg' });
        chartRef.current = chart;
        chart.setOption(option);
        resizeObserver = new ResizeObserver(() => chart.resize());
        resizeObserver.observe(chartElementRef.current);
        setError(undefined);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : '图表配置无法解析');
      }
    };

    void renderChart();
    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      chartRef.current?.dispose();
      chartRef.current = null;
    };
  }, [optionSource, selectedDays]);

  if (error) {
    return (
      <div className="echarts-error" role="alert">
        ECharts 配置错误：{error}
      </div>
    );
  }

  return (
    <figure className="echarts-figure">
      {rangeSelector && (
        <div className="echarts-range-selector" aria-label="图表时间范围">
          {rangeSelector.options.map((days) => (
            <button
              type="button"
              className={selectedDays === days ? 'is-active' : ''}
              aria-pressed={selectedDays === days}
              onClick={() => setSelectedDays(days)}
              key={days}
            >
              最近 {days} 天
            </button>
          ))}
        </div>
      )}
      <div
        ref={chartElementRef}
        className="echarts-chart"
        role="img"
        aria-label="数据图表"
        style={{ width: '100%', height: 360, minHeight: 280 }}
      />
    </figure>
  );
}
