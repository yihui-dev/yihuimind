'use client';

import { useEffect, useState } from 'react';

const storageKey = 'yihuimind:recent-projects';
const recentChangeEvent = 'yihuimind:recent-projects-change';

type RecentVisits = Record<string, number>;

function readRecentVisits(): RecentVisits {
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    return Object.fromEntries(
      Object.entries(parsed as Record<string, unknown>).filter(
        (entry): entry is [string, number] => typeof entry[1] === 'number',
      ),
    );
  } catch {
    // localStorage 不可用或内容损坏时按「没有访问记录」处理，回落到默认排序。
    return {};
  }
}

/**
 * 记录并读取项目的最近访问时间（只存在本机 localStorage）。
 *
 * 首屏返回空对象，等挂载后才读本地记录，避免服务端渲染顺序和客户端不一致。
 */
export function useRecentProjectIds(currentProjectId?: string) {
  const [recentVisits, setRecentVisits] = useState<RecentVisits>({});

  useEffect(() => {
    function handleExternalChange(event: Event) {
      const detail = (event as CustomEvent<RecentVisits>).detail;
      if (detail && typeof detail === 'object') setRecentVisits(detail);
    }

    const stored = readRecentVisits();
    const next = currentProjectId ? { ...stored, [currentProjectId]: Date.now() } : stored;

    if (currentProjectId) {
      try {
        window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        // 写入失败（无痕模式、配额限制等）时只影响本次记录，不影响页面。
      }
      window.dispatchEvent(new CustomEvent(recentChangeEvent, { detail: next }));
    }

    setRecentVisits(next);
    window.addEventListener(recentChangeEvent, handleExternalChange);
    return () => window.removeEventListener(recentChangeEvent, handleExternalChange);
  }, [currentProjectId]);

  return recentVisits;
}
