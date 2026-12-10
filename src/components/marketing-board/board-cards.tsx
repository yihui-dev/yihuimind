'use client';

import {
  ArrowSquareOutIcon,
  CaretDownIcon,
  CaretUpIcon,
  CopyIcon,
  FileTextIcon,
  FolderOpenIcon,
  ImagesIcon,
} from '@phosphor-icons/react';
import * as React from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { cn } from '@/lib/utils';

import { type BoardRecord, getAccountMeta, getPlatformSvg } from './board-constants';
import {
  buildLanguageLanes,
  extractDocPathOrUrl,
  extractPublishedHref,
  getLangBadgeInfo,
  getRecordRevealTarget,
  getStatusBadgeVariant,
  getStatusDisplayLabel,
  getStatusDotColor,
  type ResolvedMediaItem,
  resolveLocalMediaItems,
  type RevealTarget,
  toDateStr,
  type TopicGroup,
  toTimeStr,
} from './board-helpers';

export function PlatformIcon({ name, className }: { name?: string; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex size-3.5 shrink-0 items-center justify-center [&_svg]:size-full',
        className,
      )}
      dangerouslySetInnerHTML={{ __html: getPlatformSvg(name) }}
    />
  );
}

export function StatusDot({
  color,
  className,
}: {
  color: 'emerald' | 'blue' | 'amber';
  className?: string;
}) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-block size-1.5 shrink-0 rounded-full',
        color === 'emerald' && 'bg-emerald-500',
        color === 'blue' && 'bg-blue-500',
        color === 'amber' && 'bg-amber-500',
        className,
      )}
    />
  );
}

const TOKEN_SPLIT_RE = /(https?:\/\/[^\s]+|#[\w\u4e00-\u9fa5]+)/g;
const BADGE_CLS = 'h-4.5 px-1.5 text-[11px] sm:h-4.5 sm:text-[11px]';
const BTN_XS_CLS = 'text-xs sm:text-xs';

export function FormattedCopy({
  text,
  clampLines = 5,
  expanded,
  onToggleExpand,
  className,
}: {
  text?: string;
  clampLines?: 4 | 5 | 6;
  expanded: boolean;
  onToggleExpand: () => void;
  className?: string;
}) {
  const ref = React.useRef<HTMLDivElement>(null);
  const [overflows, setOverflows] = React.useState(false);

  React.useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const check = () => {
      if (expanded) return;
      setOverflows(el.scrollHeight > el.clientHeight + 2);
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    return () => ro.disconnect();
  }, [text, expanded]);

  const parts = React.useMemo(() => {
    const raw = text || '';
    return raw.split(TOKEN_SPLIT_RE);
  }, [text]);

  return (
    <div className="flex flex-col items-start gap-1">
      <div
        ref={ref}
        className={cn(
          'w-full whitespace-pre-wrap break-words text-xs leading-[1.6] text-foreground/92',
          !expanded && clampLines === 4 && 'line-clamp-4',
          !expanded && clampLines === 5 && 'line-clamp-5',
          !expanded && clampLines === 6 && 'line-clamp-6',
          className,
        )}
      >
        {parts.map((part, idx) => {
          if (!part) return null;
          if (/^https?:\/\//i.test(part)) {
            return (
              <a
                key={idx}
                href={part}
                target="_blank"
                rel="noopener noreferrer"
                className="break-all font-medium text-blue-600 underline-offset-4 hover:underline"
                onClick={(e) => e.stopPropagation()}
              >
                {part}
              </a>
            );
          }
          if (part.startsWith('#')) {
            return (
              <span key={idx} className="font-medium text-muted-foreground">
                {part}
              </span>
            );
          }
          return <React.Fragment key={idx}>{part}</React.Fragment>;
        })}
      </div>
      {(overflows || expanded) && (
        <button
          type="button"
          onClick={onToggleExpand}
          className="inline-flex cursor-pointer items-center gap-0.5 text-[11px] font-medium text-muted-foreground transition-colors hover:text-foreground"
        >
          <span>{expanded ? '收起全文' : '展开全文'}</span>
          {expanded ? <CaretUpIcon className="size-3" /> : <CaretDownIcon className="size-3" />}
        </button>
      )}
    </div>
  );
}

export function MediaPreviewBox({
  title,
  mediaItems,
  demoVisual,
  attachments,
  onOpenLightbox,
}: {
  title: string;
  mediaItems: ResolvedMediaItem[];
  demoVisual?: BoardRecord['demoVisual'];
  attachments?: BoardRecord['attachments'];
  onOpenLightbox: (title: string, items: ResolvedMediaItem[], startIndex: number) => void;
}) {
  if (mediaItems.length > 0) {
    const firstVideo = mediaItems.find((m) => m.type === 'video');
    const imageItems = mediaItems.filter((m) => m.type === 'image');

    if (firstVideo) {
      return (
        <div className="overflow-hidden rounded-xl border border-border bg-zinc-950">
          <video
            className="block max-h-[420px] w-full object-contain"
            controls
            playsInline
            preload="metadata"
            poster={firstVideo.posterUrl || undefined}
            src={firstVideo.streamUrl}
          />
        </div>
      );
    }

    if (imageItems.length > 0) {
      const count = imageItems.length;
      return (
        <div className="relative overflow-hidden rounded-xl border border-border bg-muted/30">
          {count > 1 && (
            <div className="pointer-events-none absolute top-2 left-2 z-10 inline-flex items-center gap-1 rounded-md bg-zinc-900/75 px-2 py-0.5 text-[11px] font-medium text-white backdrop-blur-xs">
              <ImagesIcon className="size-3" />
              <span>共 {count} 张 · 点击预览</span>
            </div>
          )}
          <div className={cn('grid gap-1', count === 1 ? 'grid-cols-1' : 'grid-cols-2')}>
            {imageItems.map((img, idx) => (
              <button
                key={`${img.streamUrl}-${idx}`}
                type="button"
                onClick={() => onOpenLightbox(title || '配图预览', imageItems, idx)}
                title={`点击弹框轮播预览 (${idx + 1}/${count})：${img.name}`}
                className={cn(
                  'group relative block cursor-zoom-in overflow-hidden bg-muted/40 text-left focus-visible:outline-none',
                  count === 3 && idx === 0 && 'col-span-2',
                )}
              >
                <img
                  loading="lazy"
                  src={img.streamUrl}
                  alt={img.name}
                  className={cn(
                    'block w-full object-cover transition-transform duration-200 group-hover:scale-[1.015]',
                    count === 1 ? 'max-h-[380px] object-contain bg-zinc-950/3' : 'aspect-[4/3]',
                  )}
                />
                {count > 1 && (
                  <span className="pointer-events-none absolute right-1.5 bottom-1.5 rounded bg-zinc-900/70 px-1.5 py-0.5 font-mono text-[11px] font-medium text-white">
                    {idx + 1}/{count}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      );
    }
  }

  if (demoVisual && Array.isArray(demoVisual.slides)) {
    return (
      <div className="overflow-hidden rounded-xl border border-border bg-muted/25 p-2.5">
        <div
          className={cn(
            'grid gap-2',
            demoVisual.slides.length > 1 ? 'sm:grid-cols-2' : 'grid-cols-1',
          )}
        >
          {demoVisual.slides.map((s, idx) => (
            <div
              key={idx}
              className={cn(
                'flex flex-col justify-between gap-2.5 rounded-lg border p-3',
                s.theme === 'dark'
                  ? 'border-zinc-800 bg-zinc-900 text-zinc-100'
                  : 'border-border bg-card text-foreground',
              )}
            >
              <span
                className={cn(
                  'w-fit rounded px-1.5 py-0.5 text-[11px] font-medium',
                  s.theme === 'dark'
                    ? 'bg-zinc-800 text-zinc-300'
                    : 'bg-muted text-muted-foreground',
                )}
              >
                {s.badge}
              </span>
              <div>
                <div className="text-xs font-semibold leading-snug">{s.title}</div>
                <div
                  className={cn(
                    'mt-1 text-xs leading-relaxed',
                    s.theme === 'dark' ? 'text-zinc-400' : 'text-muted-foreground',
                  )}
                >
                  {s.sub}
                </div>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-2 flex items-center justify-between gap-2 px-0.5 text-[11px] text-muted-foreground">
          <span>{demoVisual.aspect}</span>
          <span className="truncate">{(attachments || []).map((a) => a.name).join(' · ')}</span>
        </div>
      </div>
    );
  }

  if (attachments && attachments.length > 0) {
    return (
      <div className="grid gap-2 rounded-xl border border-border bg-muted/20 p-2.5">
        {attachments.map((a, idx) => {
          const url = a.url || '';
          const isImg =
            (a.type || '').startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(a.name || '');
          return (
            <div key={idx} className="rounded-lg border border-border bg-card p-2.5">
              <span className="text-[11px] font-medium text-muted-foreground">
                素材 {idx + 1}/{attachments.length}
              </span>
              {url && isImg && (
                <img
                  src={url}
                  alt={a.name || ''}
                  className="my-2 max-h-44 rounded-md object-contain"
                />
              )}
              <div className="truncate text-xs font-medium text-foreground">
                {a.name || '媒体素材'}
              </div>
            </div>
          );
        })}
      </div>
    );
  }

  return null;
}

export function ChannelCard({
  rec,
  group,
  activeVarIdx,
  expandedMap,
  canRevealLocal = false,
  onToggleExpand,
  onSelectVariant,
  onCopy,
  onRevealInFinder,
}: {
  rec: BoardRecord;
  group: TopicGroup;
  activeVarIdx: number;
  expandedMap: Record<string, boolean>;
  canRevealLocal?: boolean;
  onToggleExpand: (key: string) => void;
  onSelectVariant: (groupKey: string, idx: number) => void;
  onCopy: (text: string | undefined, label: string) => void;
  onRevealInFinder?: (target: RevealTarget) => void;
}) {
  const platforms = rec.platforms && rec.platforms.length > 0 ? rec.platforms : ['Threads'];
  const timeStr = rec.scheduledAt ? toTimeStr(rec.scheduledAt) : '--:--';
  const docPath = extractDocPathOrUrl(rec);
  const revealTarget = React.useMemo(() => getRecordRevealTarget(rec), [rec]);
  const pubHref = extractPublishedHref(rec.publishedUrl || rec.published_url);
  const hasComment = Boolean((rec.commentContent || '').trim());

  const recKey = String(rec.recordId || rec.record_id || '').replace(/[^a-zA-Z0-9_-]/g, '_');
  const chBodyKey = `ch_body_${recKey}`;
  const recVarIdx = group.recordVariantIndex.get(rec.recordId);
  const showVarSwitch = group.variants.length > 1 && typeof recVarIdx === 'number';
  const varObj = showVarSwitch ? group.variants[recVarIdx] : null;

  return (
    <Card className="justify-between gap-2.5 rounded-xl p-3 transition-colors hover:border-foreground/20">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {platforms.map((p, idx) => (
              <React.Fragment key={p}>
                {idx > 0 && <span className="text-[11px] text-muted-foreground">+</span>}
                <span className="inline-flex items-center gap-1 rounded-md border border-border/80 bg-muted/40 px-1.5 py-0.5 text-xs font-medium text-foreground">
                  <PlatformIcon name={p} className="size-3" />
                  <span>{p.replace(' (Twitter)', '')}</span>
                </span>
              </React.Fragment>
            ))}
            <span className="font-mono text-xs text-muted-foreground">· {timeStr}</span>
          </div>

          <Badge variant={getStatusBadgeVariant(rec.status)} size="sm" className={BADGE_CLS}>
            <StatusDot color={getStatusDotColor(rec.status)} />
            <span>{getStatusDisplayLabel(rec)}</span>
          </Badge>
        </div>

        <FormattedCopy
          text={rec.bodyContent}
          clampLines={4}
          expanded={Boolean(expandedMap[chBodyKey])}
          onToggleExpand={() => onToggleExpand(chBodyKey)}
        />

        {hasComment && (
          <div className="flex flex-col gap-1.5 rounded-lg border border-dashed border-border bg-muted/30 p-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-muted-foreground">二楼评论</span>
              <Button
                size="xs"
                className={BTN_XS_CLS}
                variant="outline"
                onClick={() => onCopy(rec.commentContent, '已复制二楼评论')}
              >
                <CopyIcon className="size-3" />
                复制二楼
              </Button>
            </div>
            <FormattedCopy
              text={rec.commentContent}
              clampLines={4}
              expanded={Boolean(expandedMap[`ch_comment_${recKey}`])}
              onToggleExpand={() => onToggleExpand(`ch_comment_${recKey}`)}
              className="text-xs text-muted-foreground"
            />
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {showVarSwitch && varObj && (
            <Button
              size="xs"
              className={BTN_XS_CLS}
              variant={recVarIdx === activeVarIdx ? 'secondary' : 'ghost'}
              onClick={() => onSelectVariant(group.key, recVarIdx)}
              title="切换左侧画面预览至此渠道版本"
            >
              {varObj.tabLabel}
            </Button>
          )}
          {pubHref && (
            <Badge
              variant="success"
              size="sm"
              className={BADGE_CLS}
              render={<a href={pubHref} target="_blank" rel="noopener noreferrer" />}
            >
              已发帖
              <ArrowSquareOutIcon className="size-3" />
            </Badge>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <Button
            size="xs"
            className={BTN_XS_CLS}
            variant="outline"
            onClick={() => onCopy(rec.bodyContent, '已复制正文')}
          >
            <CopyIcon className="size-3" />
            复制正文
          </Button>
          {canRevealLocal && revealTarget && onRevealInFinder && (
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={`在 Finder 中打开${revealTarget.label}`}
              title={`在 Finder 中打开${revealTarget.label} (${revealTarget.fileName})`}
              onClick={() => onRevealInFinder(revealTarget)}
            >
              <FolderOpenIcon className="size-3.5" />
            </Button>
          )}

          {docPath && (
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label="打开 Markdown 原文"
              title={`打开 Markdown 原文 (${docPath})`}
              render={<a href={docPath} target="_blank" rel="noopener noreferrer" />}
            >
              <FileTextIcon className="size-3.5" />
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}

export function TopicGroupCard({
  group,
  collapsed,
  activeVarIdx,
  expandedMap,
  canRevealLocal = false,
  onToggleCollapse,
  onSelectVariant,
  onToggleExpand,
  onCopy,
  onOpenLightbox,
  onRevealInFinder,
}: {
  group: TopicGroup;
  collapsed: boolean;
  activeVarIdx: number;
  expandedMap: Record<string, boolean>;
  canRevealLocal?: boolean;
  onToggleCollapse: () => void;
  onSelectVariant: (groupKey: string, idx: number) => void;
  onToggleExpand: (key: string) => void;
  onCopy: (text: string | undefined, label: string) => void;
  onOpenLightbox: (title: string, items: ResolvedMediaItem[], startIndex: number) => void;
  onRevealInFinder?: (target: RevealTarget) => void;
}) {
  const hasMedia = group.variants.length > 0;
  const safeVarIdx = activeVarIdx < group.variants.length ? activeVarIdx : 0;
  const activeVar = hasMedia ? group.variants[safeVarIdx] : null;
  const lanes = React.useMemo(() => buildLanguageLanes(group.records), [group.records]);

  return (
    <Card className="overflow-hidden rounded-2xl">
      <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-border/70 bg-muted/25 px-3.5 py-2.5">
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
          <Badge variant="default" size="sm" className={cn(BADGE_CLS, 'font-mono')}>
            {group.indexStr}
          </Badge>
          <h3 className="m-0 text-[13px] font-semibold leading-snug text-foreground">
            {group.label}
          </h3>
          <span className="font-mono text-xs text-muted-foreground">{group.timeWindow}</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {group.counts['编写中'] > 0 && (
            <Badge variant="warning" size="sm" className={BADGE_CLS}>
              <StatusDot color="amber" />
              编写中 {group.counts['编写中']}
            </Badge>
          )}
          {group.counts['待发布'] > 0 && (
            <Badge variant="info" size="sm" className={BADGE_CLS}>
              <StatusDot color="blue" />
              待发布 {group.counts['待发布']}
            </Badge>
          )}
          {group.counts['发布完'] > 0 && (
            <Badge variant="success" size="sm" className={BADGE_CLS}>
              <StatusDot color="emerald" />
              已发布 {group.counts['发布完']}
            </Badge>
          )}
          <Button size="xs" className={BTN_XS_CLS} variant="ghost" onClick={onToggleCollapse}>
            {collapsed ? `展开 (${group.count})` : '收起'}
            {collapsed ? <CaretDownIcon className="size-3" /> : <CaretUpIcon className="size-3" />}
          </Button>
        </div>
      </div>

      {!collapsed && (
        <div
          className={cn(
            'grid gap-4 p-3.5',
            hasMedia && 'lg:grid-cols-[minmax(260px,320px)_minmax(0,1fr)] lg:items-start',
          )}
        >
          {hasMedia && activeVar && (
            <div className="flex flex-col gap-2 lg:sticky lg:top-3">
              {group.variants.length > 1 && (
                <div className="flex flex-wrap gap-1">
                  {group.variants.map((v, vIdx) => (
                    <Button
                      key={v.idx}
                      size="xs"
                      className={BTN_XS_CLS}
                      variant={vIdx === safeVarIdx ? 'default' : 'outline'}
                      onClick={() => onSelectVariant(group.key, vIdx)}
                    >
                      {v.tabLabel}
                    </Button>
                  ))}
                </div>
              )}

              <MediaPreviewBox
                title={group.label || '配图预览'}
                mediaItems={activeVar.items}
                onOpenLightbox={onOpenLightbox}
              />

              <div className="flex items-center justify-between gap-2 px-0.5 text-[11px] text-muted-foreground">
                <span className="truncate" title={activeVar.fileName}>
                  {activeVar.fileName}
                </span>
                <div className="flex shrink-0 items-center gap-1.5">
                  {canRevealLocal && activeVar.items[0] && onRevealInFinder && (
                    <Button
                      size="xs"
                      variant="ghost"
                      className="h-5 gap-1 px-1.5 text-[11px] text-muted-foreground hover:text-foreground sm:h-5 sm:text-[11px]"
                      aria-label={`在 Finder 中打开素材原文件 ${activeVar.items[0].name}`}
                      title={`在 Finder 中打开素材原文件 (${activeVar.items[0].name})`}
                      onClick={() =>
                        onRevealInFinder({
                          path: activeVar.items[0].path,
                          label: '素材原文件',
                          fileName: activeVar.items[0].name,
                        })
                      }
                    >
                      <FolderOpenIcon className="size-3" />
                      <span>Finder</span>
                    </Button>
                  )}
                  <span className="shrink-0">
                    {group.variants.length > 1
                      ? `版本 ${safeVarIdx + 1}/${group.variants.length}`
                      : group.mediaKind}
                  </span>
                </div>
              </div>
            </div>
          )}

          <div className="flex min-w-0 flex-col gap-3">
            {lanes.map((lane) => (
              <div
                key={lane.info.short}
                className="flex flex-col gap-2.5 rounded-xl border border-border/70 bg-muted/15 p-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="outline" size="sm" className={BADGE_CLS}>
                      {lane.info.label}
                    </Badge>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {lane.accounts.map(([rawAcc, meta]) => {
                        const shortAcc = rawAcc.replace(/\s*[（(].*$/, '') || meta.handle || rawAcc;
                        return (
                          <span
                            key={rawAcc}
                            className="inline-flex items-center gap-1.5 rounded-full border border-border/80 bg-background px-2 py-0.5 text-xs font-medium text-foreground"
                          >
                            <img
                              src={meta.avatar}
                              alt=""
                              className="size-3.5 rounded-full object-cover"
                            />
                            <span>{shortAcc}</span>
                          </span>
                        );
                      })}
                    </div>
                  </div>
                  <span className="text-[11px] font-medium text-muted-foreground">
                    {lane.records.length} 个分发渠道
                  </span>
                </div>

                <div
                  className={cn(
                    'grid gap-2.5',
                    lane.records.length > 1 ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1',
                  )}
                >
                  {lane.records.map((r) => (
                    <ChannelCard
                      key={r.recordId}
                      rec={r}
                      group={group}
                      activeVarIdx={safeVarIdx}
                      expandedMap={expandedMap}
                      canRevealLocal={canRevealLocal}
                      onToggleExpand={onToggleExpand}
                      onSelectVariant={onSelectVariant}
                      onCopy={onCopy}
                      onRevealInFinder={onRevealInFinder}
                    />
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </Card>
  );
}

export function SocialCard({
  rec,
  currentView,
  selectedPlatform,
  activePlatformOverride,
  expandedMap,
  canRevealLocal = false,
  onSwitchCardPlatform,
  onToggleExpand,
  onCopy,
  onOpenLightbox,
  onRevealInFinder,
}: {
  rec: BoardRecord;
  currentView: 'day' | 'week' | 'month' | 'kanban';
  selectedPlatform: string;
  activePlatformOverride?: string;
  expandedMap: Record<string, boolean>;
  canRevealLocal?: boolean;
  onSwitchCardPlatform: (recordId: string, pf: string) => void;
  onToggleExpand: (key: string) => void;
  onCopy: (text: string | undefined, label: string) => void;
  onOpenLightbox: (title: string, items: ResolvedMediaItem[], startIndex: number) => void;
  onRevealInFinder?: (target: RevealTarget) => void;
}) {
  const platforms = rec.platforms && rec.platforms.length > 0 ? rec.platforms : ['Threads'];
  const activePf =
    activePlatformOverride && platforms.includes(activePlatformOverride)
      ? activePlatformOverride
      : selectedPlatform !== 'ALL' && platforms.includes(selectedPlatform)
        ? selectedPlatform
        : platforms[0];

  const acc = getAccountMeta(rec.account);
  const handle = activePf.includes('X') ? acc.xHandle : acc.handle;
  const timeStr = rec.scheduledAt ? toTimeStr(rec.scheduledAt) : '--:--';
  const dateStr = rec.scheduledAt ? toDateStr(rec.scheduledAt) : '';
  const timeDisplay = currentView === 'day' ? timeStr : `${dateStr.slice(5)} ${timeStr}`;

  const hasComment = Boolean((rec.commentContent || '').trim());
  const docPath = extractDocPathOrUrl(rec);
  const revealTarget = React.useMemo(() => getRecordRevealTarget(rec), [rec]);
  const pubHref = extractPublishedHref(rec.publishedUrl || rec.published_url);
  const langInfo = getLangBadgeInfo(rec.language);
  const mediaItems = React.useMemo(
    () => resolveLocalMediaItems(rec.localAssetPath),
    [rec.localAssetPath],
  );

  const recKey = String(rec.recordId || rec.record_id || '').replace(/[^a-zA-Z0-9_-]/g, '_');
  const bodyKey = `body_${recKey}`;
  const commentKey = `comment_${recKey}`;

  return (
    <Card className="overflow-hidden rounded-2xl">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/70 bg-muted/20 px-3.5 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge variant="outline" size="sm" className={cn(BADGE_CLS, 'font-mono')}>
            {timeDisplay}
          </Badge>
          <Badge variant={getStatusBadgeVariant(rec.status)} size="sm" className={BADGE_CLS}>
            <StatusDot color={getStatusDotColor(rec.status)} />
            <span>{getStatusDisplayLabel(rec)}</span>
          </Badge>
          <Badge variant="secondary" size="sm" className={BADGE_CLS}>
            {langInfo.short}
          </Badge>
        </div>

        <div className="flex flex-wrap items-center gap-1">
          <div className="flex flex-wrap items-center gap-0.5 rounded-lg border border-border/80 bg-background p-0.5">
            {platforms.map((p) => {
              const isActive = p === activePf;
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => onSwitchCardPlatform(rec.recordId, p)}
                  className={cn(
                    'inline-flex cursor-pointer items-center gap-1 rounded-md px-1.5 py-0.5 text-[11px] font-medium transition-colors',
                    isActive
                      ? 'bg-primary text-primary-foreground shadow-2xs'
                      : 'text-muted-foreground hover:bg-accent hover:text-foreground',
                  )}
                >
                  <PlatformIcon name={p} className="size-3" />
                  <span>{p.replace(' (Twitter)', '')}</span>
                </button>
              );
            })}
          </div>

          {pubHref && (
            <Badge
              variant="success"
              size="sm"
              className={BADGE_CLS}
              render={<a href={pubHref} target="_blank" rel="noopener noreferrer" />}
            >
              已发帖
              <ArrowSquareOutIcon className="size-3" />
            </Badge>
          )}

          {canRevealLocal && revealTarget && onRevealInFinder && (
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={`在 Finder 中打开${revealTarget.label}`}
              title={`在 Finder 中打开${revealTarget.label} (${revealTarget.fileName})`}
              onClick={() => onRevealInFinder(revealTarget)}
            >
              <FolderOpenIcon className="size-3.5" />
            </Button>
          )}

          {docPath && (
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label="打开 Markdown 原文"
              title={`打开 Markdown 原文 (${docPath})`}
              render={<a href={docPath} target="_blank" rel="noopener noreferrer" />}
            >
              <FileTextIcon className="size-3.5" />
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-col gap-3 p-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2.5">
            <img
              src={acc.avatar}
              alt={acc.displayName}
              className={cn(
                'size-8 shrink-0 rounded-full border border-border object-cover',
                activePf.includes('Instagram') &&
                  'ring-2 ring-pink-500/40 ring-offset-1 ring-offset-background',
              )}
            />
            <div className="flex min-w-0 flex-col">
              <span className="truncate text-[13px] font-semibold leading-tight text-foreground">
                {acc.displayName}
              </span>
              <span className="truncate text-[11px] text-muted-foreground">{handle}</span>
            </div>
          </div>

          <Button
            size="xs"
            className={BTN_XS_CLS}
            variant="outline"
            onClick={() => onCopy(rec.bodyContent, '已复制正文')}
          >
            <CopyIcon className="size-3" />
            复制正文
          </Button>
        </div>

        <div
          className={cn(
            'flex flex-col gap-2.5',
            hasComment && 'border-l-2 border-border/80 pl-3.5 ml-3.5',
          )}
        >
          <FormattedCopy
            text={rec.bodyContent}
            clampLines={6}
            expanded={Boolean(expandedMap[bodyKey])}
            onToggleExpand={() => onToggleExpand(bodyKey)}
          />

          <MediaPreviewBox
            title={rec.title || '配图预览'}
            mediaItems={mediaItems}
            demoVisual={rec.demoVisual}
            attachments={rec.attachments}
            onOpenLightbox={onOpenLightbox}
          />
          {canRevealLocal && mediaItems.length > 0 && onRevealInFinder && (
            <div className="flex items-center justify-between gap-2 px-0.5 text-[11px] text-muted-foreground">
              <span className="truncate" title={mediaItems[0].name}>
                {mediaItems.length > 1
                  ? `${mediaItems[0].name} 等 ${mediaItems.length} 个文件`
                  : mediaItems[0].name}
              </span>
              <Button
                size="xs"
                variant="ghost"
                className="h-5 shrink-0 gap-1 px-1.5 text-[11px] text-muted-foreground hover:text-foreground sm:h-5 sm:text-[11px]"
                aria-label={`在 Finder 中打开素材原文件 ${mediaItems[0].name}`}
                title={`在 Finder 中打开素材原文件 (${mediaItems[0].name})`}
                onClick={() =>
                  onRevealInFinder({
                    path: mediaItems[0].path,
                    label: '素材原文件',
                    fileName: mediaItems[0].name,
                  })
                }
              >
                <FolderOpenIcon className="size-3" />
                <span>Finder</span>
              </Button>
            </div>
          )}
        </div>

        {hasComment && (
          <div className="flex flex-col gap-2 rounded-xl border border-border/80 bg-muted/25 p-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <img
                  src={acc.avatar}
                  alt=""
                  className="size-4.5 shrink-0 rounded-full object-cover"
                />
                <span className="truncate text-xs font-semibold text-foreground">{handle}</span>
                <Badge variant="outline" size="sm" className={BADGE_CLS}>
                  二楼评论区
                </Badge>
              </div>
              <Button
                size="xs"
                className={BTN_XS_CLS}
                variant="outline"
                onClick={() => onCopy(rec.commentContent, '已复制二楼评论')}
              >
                <CopyIcon className="size-3" />
                复制评论
              </Button>
            </div>

            <FormattedCopy
              text={rec.commentContent}
              clampLines={4}
              expanded={Boolean(expandedMap[commentKey])}
              onToggleExpand={() => onToggleExpand(commentKey)}
              className="text-xs text-muted-foreground"
            />
          </div>
        )}
      </div>
    </Card>
  );
}

export function WaterfallCards({
  records,
  mode = 'full',
  currentView,
  selectedPlatform,
  cardActivePlatform,
  expandedMap,
  canRevealLocal = false,
  onSwitchCardPlatform,
  onToggleExpand,
  onCopy,
  onOpenLightbox,
  onRevealInFinder,
}: {
  records: BoardRecord[];
  mode?: 'full' | 'split';
  currentView: 'day' | 'week' | 'month' | 'kanban';
  selectedPlatform: string;
  cardActivePlatform: Record<string, string>;
  expandedMap: Record<string, boolean>;
  canRevealLocal?: boolean;
  onSwitchCardPlatform: (recordId: string, pf: string) => void;
  onToggleExpand: (key: string) => void;
  onCopy: (text: string | undefined, label: string) => void;
  onOpenLightbox: (title: string, items: ResolvedMediaItem[], startIndex: number) => void;
  onRevealInFinder?: (target: RevealTarget) => void;
}) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const [colCount, setColCount] = React.useState(mode === 'split' ? 2 : 3);

  React.useLayoutEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const updateCols = () => {
      const w = el.clientWidth || 1200;
      if (mode === 'split') {
        if (w >= 1150) setColCount(3);
        else if (w >= 680) setColCount(2);
        else setColCount(1);
      } else {
        if (w >= 1440) setColCount(4);
        else if (w >= 1020) setColCount(3);
        else if (w >= 640) setColCount(2);
        else setColCount(1);
      }
    };
    updateCols();
    const ro = new ResizeObserver(updateCols);
    ro.observe(el);
    return () => ro.disconnect();
  }, [mode]);

  const columns = React.useMemo(() => {
    const cols: BoardRecord[][] = Array.from({ length: colCount }, () => []);
    records.forEach((r, idx) => {
      cols[idx % colCount].push(r);
    });
    return cols;
  }, [records, colCount]);

  return (
    <div
      ref={containerRef}
      className="grid items-start gap-3.5"
      style={{ gridTemplateColumns: `repeat(${colCount}, minmax(0, 1fr))` }}
    >
      {columns.map((colRecords, cIdx) => (
        <div key={cIdx} className="flex min-w-0 flex-col gap-3.5">
          {colRecords.map((rec) => (
            <SocialCard
              key={rec.recordId}
              rec={rec}
              currentView={currentView}
              selectedPlatform={selectedPlatform}
              activePlatformOverride={cardActivePlatform[rec.recordId]}
              expandedMap={expandedMap}
              canRevealLocal={canRevealLocal}
              onSwitchCardPlatform={onSwitchCardPlatform}
              onToggleExpand={onToggleExpand}
              onCopy={onCopy}
              onOpenLightbox={onOpenLightbox}
              onRevealInFinder={onRevealInFinder}
            />
          ))}
        </div>
      ))}
    </div>
  );
}
