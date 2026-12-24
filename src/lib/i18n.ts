import type { WorkspaceLocale } from './config';

export type Locale = WorkspaceLocale;
export const LOCALE_COOKIE = 'yihuimind-locale';

export function pick<T>(locale: Locale, zh: T, en: T): T {
  return locale === 'en' ? en : zh;
}

export const navLabels: Record<
  Locale,
  {
    home: string;
    board: string;
    inbox: string;
    marketing: string;
    dashboard: string;
    timeline: string;
    xBookmarks: string;
    docs: string;
    skills: string;
    trash: string;
    trashTitle: string;
    projectNav: string;
    mainNav: string;
  }
> = {
  zh: {
    home: '首页',
    board: '主线看板',
    inbox: '待拍板',
    marketing: '营销看板',
    dashboard: '项目看板',
    timeline: '时间线',
    xBookmarks: 'X 收藏',
    docs: '文档库',
    skills: 'Agent Skills',
    trash: '回收站',
    trashTitle: '回收站（已删除的项目、文档和文件夹）',
    projectNav: '项目导航',
    mainNav: '主导航',
  },
  en: {
    home: 'Home',
    board: 'Board',
    inbox: 'Inbox',
    marketing: 'Marketing',
    dashboard: 'Metrics',
    timeline: 'Timeline',
    xBookmarks: 'X Bookmarks',
    docs: 'Docs',
    skills: 'Skills',
    trash: 'Trash',
    trashTitle: 'Trash (deleted projects, docs, and folders)',
    projectNav: 'Workspace navigation',
    mainNav: 'Main navigation',
  },
};
