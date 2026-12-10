'use client';

import { FileTextIcon, MagnifyingGlassIcon, PuzzlePieceIcon } from '@phosphor-icons/react';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogPopup } from '@/components/ui/dialog';
import { Kbd } from '@/components/ui/kbd';
import { usePick } from '@/components/locale-provider';
import type { WorkspaceSearchItem } from '@/lib/library';

export function WorkspaceSearch({ items }: { items: WorkspaceSearchItem[] }) {
  const t = usePick();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [remoteResults, setRemoteResults] = useState<WorkspaceSearchItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => inputRef.current?.focus());
    return () => window.cancelAnimationFrame(frame);
  }, [open]);

  useEffect(() => {
    if (!query.trim()) {
      setRemoteResults([]);
      setError('');
      setLoading(false);
      return;
    }
    const abort = new AbortController();
    setLoading(true);
    const timer = window.setTimeout(() => {
      void fetch(`/api/search?query=${encodeURIComponent(query.trim())}`, {
        signal: abort.signal,
        cache: 'no-store',
      })
        .then(async (response) => {
          if (!response.ok) throw new Error('文档搜索暂时不可用');
          return response.json();
        })
        .then((data) => {
          setRemoteResults(
            data.map(
              (item: { id: string; content: string; url: string; breadcrumbs?: string[] }) => ({
                id: item.id,
                title: item.content,
                href: item.url,
                description: item.breadcrumbs?.slice(1).join(' / ') ?? '',
                meta: item.breadcrumbs?.[0] ?? '文档',
                kind: 'document' as const,
                keywords: '',
              }),
            ),
          );
          setError('');
        })
        .catch((caught) => {
          if (caught.name !== 'AbortError') setError(caught.message);
        })
        .finally(() => {
          if (!abort.signal.aborted) setLoading(false);
        });
    }, 200);
    return () => {
      abort.abort();
      window.clearTimeout(timer);
    };
  }, [query]);

  const results = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('zh-CN');
    if (!needle) return items.slice(0, 8);
    return [
      ...remoteResults,
      ...items
        .filter((item) => item.kind === 'skill')
        .filter((item) =>
          [item.title, item.description, item.meta, item.keywords]
            .join(' ')
            .toLocaleLowerCase('zh-CN')
            .includes(needle),
        )
        .slice(0, 8),
    ].slice(0, 24);
  }, [items, query, remoteResults]);

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen);
    if (!nextOpen) {
      setQuery('');
    }
  };

  return (
    <>
      <Button
        aria-label={t('搜索文档与 Skills', 'Search docs & skills')}
        className="gap-2 text-muted-foreground hover:text-foreground"
        size="default"
        variant="outline"
        onClick={() => setOpen(true)}
      >
        <MagnifyingGlassIcon size={15} weight="bold" aria-hidden="true" />
        <span>{t('搜索', 'Search')}</span>
        <Kbd>⌘K</Kbd>
      </Button>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogPopup
          aria-label={t('搜索文档与 Skills', 'Search docs & skills')}
          className="max-w-xl overflow-hidden p-0"
          showCloseButton={false}
        >
          <div className="flex h-12 items-center gap-2.5 border-border border-b px-3.5">
            <MagnifyingGlassIcon
              className="shrink-0 text-muted-foreground"
              size={18}
              weight="bold"
              aria-hidden="true"
            />
            <input
              ref={inputRef}
              aria-label={t('搜索文档、项目或 Skill', 'Search docs, projects, or skills')}
              className="min-w-0 flex-1 bg-transparent text-foreground text-sm outline-none placeholder:text-muted-foreground/72"
              placeholder={t('搜索文档、项目或 Skill…', 'Search docs, projects, or skills…')}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <DialogClose
              render={<Button size="xs" variant="ghost" />}
              aria-label={t('关闭搜索', 'Close search')}
            >
              Esc
            </DialogClose>
          </div>

          <div className="max-h-[min(62dvh,460px)] overflow-y-auto p-1.5" aria-live="polite">
            {loading ? (
              <p className="px-3 py-2 text-muted-foreground text-xs" role="status">
                {t('正在搜索…', 'Searching…')}
              </p>
            ) : null}
            {error ? (
              <p className="px-3 py-2 text-destructive-foreground text-xs" role="alert">
                {error}
              </p>
            ) : null}

            {results.length ? (
              <div className="flex flex-col gap-0.5">
                {results.map((item) => {
                  const Icon = item.kind === 'skill' ? PuzzlePieceIcon : FileTextIcon;
                  return (
                    <Link
                      key={item.id}
                      href={item.href}
                      onClick={() => handleOpenChange(false)}
                      className="flex items-start gap-3 rounded-lg px-3 py-2.5 transition-colors hover:bg-accent focus-visible:bg-accent focus-visible:outline-none"
                    >
                      <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md border bg-card text-muted-foreground shadow-xs/5">
                        <Icon size={16} weight="bold" aria-hidden="true" />
                      </span>
                      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="flex items-center justify-between gap-2">
                          <strong className="truncate font-medium text-foreground text-sm">
                            {item.title}
                          </strong>
                          {item.meta ? (
                            <Badge className="shrink-0" size="sm" variant="secondary">
                              {item.meta}
                            </Badge>
                          ) : null}
                        </span>
                        {item.description ? (
                          <small className="truncate text-muted-foreground text-xs">
                            {item.description}
                          </small>
                        ) : null}
                      </span>
                    </Link>
                  );
                })}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center gap-1 py-12 text-center">
                <strong className="font-medium text-foreground text-sm">
                  {t('没有找到匹配内容', 'No matching results')}
                </strong>
                <span className="text-muted-foreground text-xs">
                  {t(
                    '换一个项目名、文件类型或 Skill 名称试试。',
                    'Try another project name, document title, or skill keyword.',
                  )}
                </span>
              </div>
            )}
          </div>
        </DialogPopup>
      </Dialog>
    </>
  );
}
