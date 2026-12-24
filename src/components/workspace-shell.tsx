import {
  BookmarkSimpleIcon,
  CalendarBlankIcon,
  ChartBarIcon,
  FilesIcon,
  HouseIcon,
  KanbanIcon,
  MegaphoneIcon,
  PuzzlePieceIcon,
  TrashIcon,
  TrayIcon,
} from '@phosphor-icons/react/dist/ssr';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { getEnabledModules, yihuimindConfig } from '@/lib/config';
import { navLabels } from '@/lib/i18n';
import { getRequestLocale } from '@/lib/i18n-server';
import { getLiveSkillsBundle } from '@/lib/library';
import { serverActor } from '@/lib/platform/http';
import { service } from '@/lib/platform/service';

import { BrandMark } from './brand-mark';
import { LocaleSwitcher } from './locale-switcher';
import { SidebarToggle } from './sidebar-toggle';
import { WorkspaceSearch } from './workspace-search';

type WorkspaceRoute =
  | 'home'
  | 'board'
  | 'inbox'
  | 'marketing'
  | 'dashboard'
  | 'timeline'
  | 'x-bookmarks'
  | 'docs'
  | 'skills'
  | 'trash';

export async function WorkspaceShell({
  active,
  kicker,
  title,
  action,
  sidebar,
  flush,
  hideHeader,
  children,
}: {
  active: WorkspaceRoute;
  kicker?: string;
  title?: string;
  action?: ReactNode;
  sidebar?: ReactNode;
  flush?: boolean;
  hideHeader?: boolean;
  children: ReactNode;
}) {
  const modules = getEnabledModules();
  const locale = await getRequestLocale();
  const labels = navLabels[locale];
  let searchItems: Array<{
    id: string;
    title: string;
    description: string;
    meta: string;
    href: string;
    kind: 'document' | 'skill';
    keywords: string;
  }> = [];

  if (!hideHeader) {
    const home = await service('get_home', {}, await serverActor());
    const recentDocs = Array.isArray(home.documents) ? home.documents.slice(0, 8) : [];
    const liveSkills = modules.skills ? getLiveSkillsBundle().skills : [];
    searchItems = [
      ...recentDocs.map(
        (document: {
          id: string;
          title: string;
          summary?: string;
          project: string;
          type: string;
          href: string;
        }) => ({
          id: `document:${document.id}`,
          title: document.title,
          description: document.summary ?? document.type,
          meta: document.project,
          href: document.href,
          kind: 'document' as const,
          keywords: '',
        }),
      ),
      ...liveSkills.map((skill) => ({
        id: `skill:${skill.id}`,
        title: skill.name,
        description: skill.summary,
        meta: skill.category,
        href: `/skills/${skill.id}`,
        kind: 'skill' as const,
        keywords: skill.category,
      })),
    ];
  }

  const allNavigation = [
    {
      id: 'home' as const,
      href: '/',
      label: labels.home,
      chord: 'g h',
      Icon: HouseIcon,
      enabled: true,
    },
    {
      id: 'board' as const,
      href: '/board',
      label: labels.board,
      chord: 'g b',
      Icon: KanbanIcon,
      enabled: true,
    },
    {
      id: 'inbox' as const,
      href: '/inbox',
      label: labels.inbox,
      chord: 'g i',
      Icon: TrayIcon,
      enabled: modules.inbox,
    },
    {
      id: 'marketing' as const,
      href: '/marketing',
      label: labels.marketing,
      chord: 'g m',
      Icon: MegaphoneIcon,
      enabled: modules.marketing,
    },
    {
      id: 'dashboard' as const,
      href: '/dashboard',
      label: labels.dashboard,
      chord: 'g d',
      Icon: ChartBarIcon,
      enabled: modules.dashboard,
    },
    {
      id: 'timeline' as const,
      href: '/timeline',
      label: labels.timeline,
      chord: 'g t',
      Icon: CalendarBlankIcon,
      enabled: true,
    },
    {
      id: 'x-bookmarks' as const,
      href: '/x-bookmarks',
      label: labels.xBookmarks,
      chord: 'g x',
      Icon: BookmarkSimpleIcon,
      enabled: modules.xBookmarks,
    },
    {
      id: 'docs' as const,
      href: '/docs',
      label: labels.docs,
      chord: 'g l',
      Icon: FilesIcon,
      enabled: true,
    },
    {
      id: 'skills' as const,
      href: '/skills',
      label: labels.skills,
      chord: 'g s',
      Icon: PuzzlePieceIcon,
      enabled: modules.skills,
    },
  ];

  const navigation = allNavigation
    .filter((item) => item.enabled)
    .map((item, idx) => ({ ...item, kbd: `⌥${idx + 1}` }));

  return (
    <main className="hub-page">
      <aside className="hub-sidebar" aria-label={labels.projectNav}>
        <div className="hub-brand-row">
          <Link className="hub-brand" href="/">
            <BrandMark className="hub-brand-mark" decorative />
            <span className="hub-brand-copy">
              <strong>{yihuimindConfig.brand.name}</strong>
            </span>
          </Link>
          <SidebarToggle />
        </div>

        <nav className="hub-nav" aria-label={labels.mainNav}>
          {navigation.map(({ id, href, label, kbd, chord, Icon }) => (
            <Link
              className={`hub-nav-item ${active === id ? 'is-active' : ''}`}
              href={href}
              key={id}
              title={`${label} (${kbd} / ${chord})`}
            >
              <Icon size={15} weight={active === id ? 'fill' : 'bold'} aria-hidden="true" />
              <span className="hub-nav-label">{label}</span>
              <kbd className="hub-nav-kbd" aria-hidden="true">
                {kbd}
              </kbd>
            </Link>
          ))}
        </nav>

        {sidebar}

        <div className="hub-sidebar-footer flex items-center gap-1.5">
          <Link
            aria-label={labels.trash}
            className={`hub-sidebar-trash ${active === 'trash' ? 'is-active' : ''}`}
            href="/trash"
            title={labels.trashTitle}
          >
            <TrashIcon
              size={14}
              weight={active === 'trash' ? 'fill' : 'regular'}
              aria-hidden="true"
            />
          </Link>
          <LocaleSwitcher />
        </div>
      </aside>

      <section className={`hub-main ${flush ? 'hub-main-flush' : ''}`}>
        {hideHeader || (flush && !kicker && !title && !action) ? null : (
          <header className="hub-header">
            {kicker || title ? (
              <div>
                {kicker ? <p className="hub-kicker">{kicker}</p> : null}
                {title ? <h1>{title}</h1> : null}
              </div>
            ) : (
              <div />
            )}
            <div className="hub-header-actions">
              <WorkspaceSearch items={searchItems} />
              {action}
            </div>
          </header>
        )}
        <div className="hub-body">{children}</div>
      </section>
    </main>
  );
}
