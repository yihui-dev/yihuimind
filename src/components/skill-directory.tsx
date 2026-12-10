'use client';

import {
  ArrowUpRightIcon,
  CheckIcon,
  ClipboardTextIcon,
  ListBulletsIcon,
  MagnifyingGlassIcon,
  SquaresFourIcon,
} from '@phosphor-icons/react';
import { Alert, ConfigProvider, Drawer, Skeleton, Table } from 'antd';
import type { TableColumnsType } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';

import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Empty,
  EmptyContent,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty';
import { Input } from '@/components/ui/input';
import { SegmentedControl, SegmentedControlItem } from '@/components/ui/segmented-control';
import { yihuimindConfig } from '@/lib/config';
import { formatChineseDateTime } from '@/lib/date-format';
import type { PersonalSkill } from '@/lib/library';

import { MarkdownDocument } from './markdown-document';

import styles from './skill-directory.module.css';

type SkillView = 'card' | 'list';
type SkillDetailResponse = {
  source: string;
};

const storageKey = 'yihuimind:skill-directory-view';
const copyFeedbackDuration = 1800;

export function SkillDirectory({
  skills,
  updatedAt,
}: {
  skills: PersonalSkill[];
  updatedAt: string;
}) {
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('全部');
  const [view, setView] = useState<SkillView>('card');
  const [activeSkill, setActiveSkill] = useState<PersonalSkill>();
  const [drawerSource, setDrawerSource] = useState('');
  const [drawerLoading, setDrawerLoading] = useState(false);
  const [drawerError, setDrawerError] = useState('');
  const [copiedSkill, setCopiedSkill] = useState('');
  const copyResetTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const categories = useMemo(
    () => ['全部', ...Array.from(new Set(skills.map((skill) => skill.category)))],
    [skills],
  );
  const entrySkillId = yihuimindConfig.skills?.entrySkillId ?? skills[0]?.id;
  const entrySkill = skills.find((skill) => skill.id === entrySkillId) ?? skills[0];
  const isEntrySkill = (skill: PersonalSkill) => Boolean(entrySkill && skill.id === entrySkill.id);
  const updatedLabel = formatChineseDateTime(updatedAt);

  const filteredSkills = useMemo(() => {
    const needle = query.trim().toLocaleLowerCase('zh-CN');
    return skills.filter((skill) => {
      const matchesCategory = category === '全部' || skill.category === category;
      const matchesQuery =
        !needle ||
        [skill.name, skill.summary, skill.category]
          .join(' ')
          .toLocaleLowerCase('zh-CN')
          .includes(needle);
      return matchesCategory && matchesQuery;
    });
  }, [category, query, skills]);

  useEffect(() => {
    const storedView = window.localStorage.getItem(storageKey);
    if (storedView === 'card' || storedView === 'list') setView(storedView);
  }, []);

  useEffect(
    () => () => {
      if (copyResetTimer.current) clearTimeout(copyResetTimer.current);
    },
    [],
  );

  useEffect(() => {
    if (!activeSkill) return;

    const controller = new AbortController();
    setDrawerSource('');
    setDrawerError('');
    setDrawerLoading(true);

    fetch(`/api/skills/${activeSkill.id}`, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error('Skill 说明加载失败');
        return response.json() as Promise<SkillDetailResponse>;
      })
      .then((payload) => setDrawerSource(payload.source))
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setDrawerError('暂时无法读取这份 Skill 说明，请稍后重试。');
      })
      .finally(() => {
        if (!controller.signal.aborted) setDrawerLoading(false);
      });

    return () => controller.abort();
  }, [activeSkill]);

  const updateView = (nextView: SkillView) => {
    setView(nextView);
    window.localStorage.setItem(storageKey, nextView);
  };

  const copySkillName = async (skillName: string) => {
    await navigator.clipboard.writeText(`$${skillName}`);
    setCopiedSkill(skillName);
    if (copyResetTimer.current) clearTimeout(copyResetTimer.current);
    copyResetTimer.current = setTimeout(() => setCopiedSkill(''), copyFeedbackDuration);
  };

  const renderCopyButton = (skillName: string) => {
    const isCopied = copiedSkill === skillName;

    return (
      <Button
        aria-label={isCopied ? `已复制 $${skillName}` : `复制 $${skillName}`}
        className="shrink-0"
        onClick={(event) => {
          event.stopPropagation();
          void copySkillName(skillName);
        }}
        size={isCopied ? 'xs' : 'icon-xs'}
        title={isCopied ? '已复制' : '复制 Skill 名称'}
        type="button"
        variant="outline"
      >
        {isCopied ? (
          <>
            <CheckIcon aria-hidden="true" size={13} weight="bold" />
            <span>已复制</span>
          </>
        ) : (
          <ClipboardTextIcon aria-hidden="true" size={13} weight="bold" />
        )}
      </Button>
    );
  };

  const columns: TableColumnsType<PersonalSkill> = [
    {
      dataIndex: 'name',
      key: 'name',
      title: 'Skill',
      width: 280,
      render: (name: string, skill) => (
        <span className={styles.tableNameGroup}>
          <button className={styles.tableName} type="button" onClick={() => setActiveSkill(skill)}>
            ${name}
          </button>
          {renderCopyButton(name)}
        </span>
      ),
    },
    {
      dataIndex: 'category',
      key: 'category',
      title: '分类',
      width: 130,
      render: (value: string, skill) => (
        <Badge size="sm" variant={isEntrySkill(skill) ? 'default' : 'secondary'}>
          {isEntrySkill(skill) ? '入口 Skill' : value}
        </Badge>
      ),
    },
    {
      dataIndex: 'summary',
      key: 'summary',
      title: '能力说明',
      ellipsis: true,
      render: (value: string) => (
        <span className={styles.tableSummary} title={value}>
          {value}
        </span>
      ),
    },
    {
      key: 'action',
      title: '',
      width: 96,
      align: 'right',
      render: (_, skill) => (
        <Button size="xs" type="button" variant="ghost" onClick={() => setActiveSkill(skill)}>
          查看说明
        </Button>
      ),
    },
  ];

  return (
    <ConfigProvider
      componentSize="small"
      locale={zhCN}
      theme={{
        token: {
          borderRadius: 8,
          colorBorderSecondary: 'var(--ym-line)',
          colorPrimary: 'var(--ym-blue)',
          colorText: 'var(--ym-ink)',
          colorTextSecondary: 'var(--ym-muted)',
          controlHeight: 28,
          fontFamily: 'inherit',
          fontSize: 12,
        },
      }}
    >
      <section className="hub-section hub-section-first" aria-labelledby="skill-directory-title">
        <div className={styles.intro}>
          <Card className="justify-center p-6">
            <div className="mb-2.5">
              <Badge size="sm" variant="secondary">
                YihuiMind Skill Registry
              </Badge>
            </div>
            <h2
              className="m-0 max-w-[680px] font-semibold text-[clamp(22px,2.4vw,30px)] text-foreground tracking-tight"
              id="skill-directory-title"
            >
              一个入口，连接你的 Agent 工作流
            </h2>
            <p className="m-0 mt-3 max-w-[720px] text-muted-foreground text-sm leading-relaxed">
              把常用分析、写作、周报与发布流程沉淀成可复用的 Agent
              Skill。你可以让总入口自动路由，也可以直接指定某个子 Skill。
            </p>
            <span className="mt-4 text-muted-foreground text-xs">
              {skills.length} 个可调用 Skill · 最近同步于 {updatedLabel}
            </span>
          </Card>

          <Card
            className="cursor-pointer justify-between p-5 text-left transition-colors hover:border-foreground/24 hover:bg-accent/40 disabled:pointer-events-none disabled:opacity-60"
            render={
              <button
                disabled={!entrySkill}
                onClick={() => entrySkill && setActiveSkill(entrySkill)}
                type="button"
              />
            }
          >
            <div>
              <span className="font-medium text-muted-foreground text-xs">
                {yihuimindConfig.skills?.entryPromptHint ?? '入口 Skill'}
              </span>
              <code className="mt-2.5 block font-bold font-mono text-2xl text-foreground tracking-tight">
                {entrySkill ? `$${entrySkill.name}` : '未配置入口'}
              </code>
              <p className="mt-2.5 mb-4 text-muted-foreground text-sm leading-relaxed">
                {yihuimindConfig.skills?.entryDescription ??
                  entrySkill?.summary ??
                  '在 yihuimind.config.ts 中配置你的默认入口 Skill。'}
              </p>
            </div>
            <span className="flex w-full items-center justify-between gap-2 border-border/60 border-t pt-3 font-medium text-foreground text-xs">
              查看入口 Skill 说明
              <ArrowUpRightIcon size={15} weight="bold" aria-hidden="true" />
            </span>
          </Card>
        </div>

        <div className={styles.directoryHeader}>
          <div>
            <h2>浏览 Skills</h2>
            <p>按名称、用途或分类查找适合当前任务的能力。</p>
          </div>

          <div className={styles.headerControls}>
            <span className={styles.resultCount}>
              {filteredSkills.length} / {skills.length}
            </span>
            <SegmentedControl aria-label="Skill 视图切换" role="group" size="default">
              <SegmentedControlItem
                aria-pressed={view === 'card'}
                data-checked={view === 'card' ? '' : undefined}
                onClick={() => updateView('card')}
              >
                <SquaresFourIcon size={14} weight="bold" aria-hidden="true" />
                卡片
              </SegmentedControlItem>
              <SegmentedControlItem
                aria-pressed={view === 'list'}
                data-checked={view === 'list' ? '' : undefined}
                onClick={() => updateView('list')}
              >
                <ListBulletsIcon size={14} weight="bold" aria-hidden="true" />
                列表
              </SegmentedControlItem>
            </SegmentedControl>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="relative w-full max-w-[440px]">
            <MagnifyingGlassIcon
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 z-10 -translate-y-1/2 text-muted-foreground"
              size={15}
              weight="bold"
            />
            <Input
              aria-label="筛选 Skills"
              className="[&_input]:pl-8.5"
              onChange={(event) => setQuery(event.target.value)}
              placeholder="搜索名称、用途或分类"
              type="search"
              value={query}
            />
          </div>
        </div>

        <div aria-label="Skill 分类筛选" className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
          {categories.map((item) => (
            <Button
              aria-pressed={category === item}
              key={item}
              onClick={() => setCategory(item)}
              size="xs"
              type="button"
              variant={category === item ? 'default' : 'outline'}
            >
              {item}
            </Button>
          ))}
        </div>

        {filteredSkills.length ? (
          view === 'card' ? (
            <div className={`${styles.directory} ${styles.card}`}>
              {filteredSkills.map((skill) => (
                <Card
                  className={`justify-between p-4 transition-colors hover:border-foreground/22 ${
                    isEntrySkill(skill) ? 'md:col-span-2 bg-muted/40' : ''
                  }`}
                  key={skill.id}
                  render={<article />}
                >
                  <div>
                    <Badge size="sm" variant={isEntrySkill(skill) ? 'default' : 'secondary'}>
                      {isEntrySkill(skill) ? '入口 Skill' : skill.category}
                    </Badge>
                    <div className="mt-3.5 flex min-w-0 items-center justify-between gap-2">
                      <button
                        className="min-w-0 cursor-pointer border-0 bg-transparent p-0 text-left font-mono font-semibold text-[15px] text-foreground hover:text-primary"
                        onClick={() => setActiveSkill(skill)}
                        type="button"
                      >
                        <span className="break-all">${skill.name}</span>
                      </button>
                      {renderCopyButton(skill.name)}
                    </div>
                    <p className="mt-2 line-clamp-3 text-muted-foreground text-xs leading-relaxed">
                      {skill.summary}
                    </p>
                  </div>

                  <button
                    className="mt-4 flex w-full cursor-pointer items-center justify-between gap-2 border-0 border-border/60 border-t bg-transparent pt-3 text-left font-medium text-muted-foreground text-xs transition-colors hover:text-foreground"
                    onClick={() => setActiveSkill(skill)}
                    type="button"
                  >
                    查看说明
                    <ArrowUpRightIcon size={15} weight="bold" aria-hidden="true" />
                  </button>
                </Card>
              ))}
            </div>
          ) : (
            <div
              className={`${styles.tableShell} account-table-shell mini-table-shell`}
              data-table-library="antd"
            >
              <Table<PersonalSkill>
                columns={columns}
                dataSource={filteredSkills}
                pagination={false}
                rowKey="id"
                scroll={{ x: 860 }}
                size="small"
                tableLayout="fixed"
              />
            </div>
          )
        ) : (
          <Empty className="mt-4 rounded-2xl border border-dashed bg-card/60 py-12">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <MagnifyingGlassIcon size={18} weight="bold" aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle className="text-base">没有匹配的 Skill</EmptyTitle>
              <EmptyDescription>清除关键词或切换到其他分类后再试。</EmptyDescription>
            </EmptyHeader>
            <EmptyContent>
              <Button
                onClick={() => {
                  setQuery('');
                  setCategory('全部');
                }}
                size="sm"
                type="button"
                variant="outline"
              >
                清除筛选
              </Button>
            </EmptyContent>
          </Empty>
        )}

        <Drawer
          destroyOnHidden
          extra={
            activeSkill ? (
              <Button
                render={<Link href={`/skills/${activeSkill.id}`} />}
                size="xs"
                variant="outline"
              >
                独立页面
                <ArrowUpRightIcon size={13} weight="bold" aria-hidden="true" />
              </Button>
            ) : null
          }
          onClose={() => setActiveSkill(undefined)}
          open={Boolean(activeSkill)}
          placement="right"
          size="large"
          title={
            activeSkill ? (
              <span className={styles.drawerTitle}>
                <small>{isEntrySkill(activeSkill) ? '入口 Skill' : activeSkill.category}</small>
                <span className={styles.drawerNameRow}>
                  <strong>${activeSkill.name}</strong>
                  {renderCopyButton(activeSkill.name)}
                </span>
              </span>
            ) : undefined
          }
        >
          {drawerLoading ? (
            <Skeleton active paragraph={{ rows: 12 }} title={{ width: '46%' }} />
          ) : drawerError ? (
            <Alert message={drawerError} showIcon type="error" />
          ) : drawerSource ? (
            <MarkdownDocument className={styles.drawerDocument} source={drawerSource} />
          ) : null}
        </Drawer>
      </section>
    </ConfigProvider>
  );
}
