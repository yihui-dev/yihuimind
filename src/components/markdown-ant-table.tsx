'use client';

import { ConfigProvider, Table } from 'antd';
import type { TableColumnsType } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import { Children, isValidElement, useState, type ReactElement, type ReactNode } from 'react';

type ElementWithChildren = ReactElement<{ children?: ReactNode }>;
type MarkdownTableRow = Record<string, ReactNode> & { key: string };
type DirectoryRow = MarkdownTableRow & { children?: DirectoryRow[] };

const INDENT_CHAR = '　';

function extractText(node: ReactNode): string {
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (isValidElement(node)) return extractText((node as ElementWithChildren).props.children);
  return '';
}

function indentDepth(node: ReactNode): number {
  const text = extractText(node);
  let depth = 0;
  while (text[depth] === INDENT_CHAR) depth += 1;
  return depth;
}

function stripLeadingIndent(node: ReactNode): ReactNode {
  if (typeof node === 'string') return node.replace(new RegExp(`^${INDENT_CHAR}+`), '');
  if (Array.isArray(node)) {
    const [first, ...rest] = node;
    return [stripLeadingIndent(first), ...rest];
  }
  return node;
}

function elementChildren(node: ReactNode): ReactNode[] {
  return isValidElement(node) ? Children.toArray((node as ElementWithChildren).props.children) : [];
}

// 外链元素（MDX 映射的 Link 是 client 组件引用）作为 antd Table dataSource
// 跨 RSC 边界序列化时会被丢弃，导致单元格渲染为空；这里在进入 dataSource
// 前把外链降级为原生 <a>，保证可序列化。
function normalizeCellNode(node: ReactNode): ReactNode {
  if (Array.isArray(node)) return node.map(normalizeCellNode);
  if (isValidElement(node)) {
    const el = node as ReactElement<{ href?: unknown; children?: ReactNode }>;
    const href = el.props?.href;
    if (typeof href === 'string' && /^https?:\/\//.test(href)) {
      return (
        <a href={href} key={el.key ?? href} rel="noreferrer noopener" target="_blank">
          {normalizeCellNode(el.props.children)}
        </a>
      );
    }
  }
  return node;
}

function rowsFromSection(section: ReactNode): ReactNode[][] {
  return elementChildren(section).map((row) =>
    elementChildren(row).map((cell) =>
      isValidElement(cell)
        ? normalizeCellNode(Children.toArray((cell as ElementWithChildren).props.children))
        : cell,
    ),
  );
}

const COLLAPSED_ROW_COUNT = 3;

export function MarkdownAntTable({ children }: { children?: ReactNode }) {
  const [collapsed, setCollapsed] = useState(true);
  const sections = Children.toArray(children);
  const head = sections.find((section) => isValidElement(section) && section.type === 'thead');
  const body = sections.find((section) => isValidElement(section) && section.type === 'tbody');
  const headings = head ? (rowsFromSection(head)[0] ?? []) : [];
  const rows = body ? rowsFromSection(body) : [];
  const columnCount = Math.max(headings.length, ...rows.map((row) => row.length), 0);

  const columns: TableColumnsType<MarkdownTableRow> = Array.from(
    { length: columnCount },
    (_, index) => {
      const title = headings[index] ?? `列 ${index + 1}`;
      // 日期列不给宽度的话会被挤到只剩几个字符宽，2026-08-23 被折成两行很难看。
      const isTimeColumn = /(时间|日期)$/.test(extractText(headings[index]).trim());

      return {
        dataIndex: `column-${index}`,
        key: `column-${index}`,
        title,
        ...(isTimeColumn ? { className: 'markdown-ant-table-time', width: 104 } : {}),
      };
    },
  );
  const isDirectoryTable = extractText(headings[0]).trim() === '内容';

  let dataSource: MarkdownTableRow[];
  if (isDirectoryTable) {
    const roots: DirectoryRow[] = [];
    const stack: DirectoryRow[] = [];
    rows.forEach((cells, rowIndex) => {
      const depth = indentDepth(cells[0]);
      const row = Object.fromEntries([
        ['key', `row-${rowIndex}`],
        ...cells.map((cell, columnIndex) => [
          `column-${columnIndex}`,
          columnIndex === 0 ? stripLeadingIndent(cell) : cell,
        ]),
      ]) as DirectoryRow;
      stack.length = Math.min(stack.length, depth);
      const parent = stack[depth - 1];
      if (parent) {
        (parent.children ??= []).push(row);
      } else {
        roots.push(row);
      }
      stack[depth] = row;
    });
    dataSource = roots;
  } else {
    dataSource = rows.map(
      (cells, rowIndex) =>
        Object.fromEntries([
          ['key', `row-${rowIndex}`],
          ...cells.map((cell, columnIndex) => [`column-${columnIndex}`, cell]),
        ]) as MarkdownTableRow,
    );
  }

  const canCollapse = dataSource.length > COLLAPSED_ROW_COUNT;
  const visibleDataSource =
    canCollapse && collapsed ? dataSource.slice(0, COLLAPSED_ROW_COUNT) : dataSource;

  return (
    <ConfigProvider
      componentSize="small"
      locale={zhCN}
      theme={{
        token: {
          borderRadius: 6,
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
      <div
        className="markdown-ant-table account-table-shell mini-table-shell not-prose"
        data-table-library="antd"
      >
        <Table<MarkdownTableRow>
          columns={columns}
          dataSource={visibleDataSource}
          expandable={
            isDirectoryTable
              ? // 默认只摊开第一级文件夹：整棵树全展开时，二级、三级目录会把表格拉得很长。
                {
                  defaultExpandedRowKeys: dataSource.map((row) => row.key as string),
                  indentSize: 16,
                }
              : undefined
          }
          pagination={false}
          rowKey="key"
          scroll={{ x: 'max-content' }}
          size="small"
        />
        {canCollapse ? (
          <button
            className="markdown-ant-table-toggle"
            onClick={() => setCollapsed((value) => !value)}
            type="button"
          >
            {collapsed ? `展开全部（共 ${dataSource.length} 行）` : '收起表格'}
          </button>
        ) : null}
      </div>
    </ConfigProvider>
  );
}
