'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';

/** 滚动速度（px/s）和两端的停顿时间（s），用来按名字长度换算动画时长。 */
const pixelsPerSecond = 42;
const dwellSeconds = 0.8;
/** 三个点按钮压在行尾，末尾几个字要多滚一点才能从按钮底下露出来。 */
const actionsWidth = 22;

/**
 * 侧边栏条目标题：默认单行省略号；名字放不下时，鼠标悬停到这一行就把
 * 被截掉的部分像轮播一样滚出来，鼠标移开立刻复位。
 *
 * 距离必须在悬停时实测（侧边栏宽度、字体加载、缩放都会影响），所以走 JS 量一次，
 * 再把结果交给 CSS 动画，避免用 JS 逐帧驱动。
 */
export function DocsSidebarLabel({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [scroll, setScroll] = useState<{ distance: number; duration: number } | null>(null);

  useEffect(() => {
    const label = ref.current;
    const row = label?.closest('.docs-sidebar-row');
    if (!label || !row) return;

    function measure() {
      const overflow = label!.scrollWidth - label!.clientWidth;
      if (overflow <= 1) {
        setScroll(null);
        return;
      }

      const distance = overflow + (row!.querySelector('.docs-sidebar-actions') ? actionsWidth : 0);
      setScroll({ distance, duration: (distance / pixelsPerSecond) * 2 + dwellSeconds * 2 });
    }

    function reset() {
      setScroll(null);
    }

    row.addEventListener('mouseenter', measure);
    row.addEventListener('mouseleave', reset);
    return () => {
      row.removeEventListener('mouseenter', measure);
      row.removeEventListener('mouseleave', reset);
    };
  }, []);

  return (
    <span
      className={`docs-sidebar-label${scroll ? ' is-scrolling' : ''}`}
      ref={ref}
      style={
        scroll
          ? ({
              '--ym-marquee-distance': `${scroll.distance}px`,
              '--ym-marquee-duration': `${scroll.duration.toFixed(2)}s`,
            } as React.CSSProperties)
          : undefined
      }
    >
      <span className="docs-sidebar-label-inner">{children}</span>
    </span>
  );
}
