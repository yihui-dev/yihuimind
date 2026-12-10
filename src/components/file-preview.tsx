'use client';

import { ArrowsOutSimpleIcon } from '@phosphor-icons/react';
import { ConfigProvider, Table } from 'antd';
import type { TableColumnsType } from 'antd';
import zhCN from 'antd/locale/zh_CN';
import Papa from 'papaparse';
import dynamic from 'next/dynamic';
import { useMemo, useRef } from 'react';

import type { FileFormat, FileRenderMode } from '@/lib/library';

import { DocumentInfoPopover } from './document-info-popover';
import { MarkdownDocument } from './markdown-document';
import { FileActionsMenu } from './file-actions-menu';

const ExcalidrawPreview = dynamic(
  () => import('./excalidraw-preview').then((module) => module.ExcalidrawPreview),
  { ssr: false, loading: () => <p className="file-preview-loading">正在加载画布…</p> },
);

export function FilePreview({
  id,
  title,
  format,
  renderMode,
  source,
  absolutePath,
  relativePath,
  fileName,
  documentType,
  updatedAt,
}: {
  id: string;
  title: string;
  format: FileFormat;
  renderMode: FileRenderMode;
  source?: string;
  absolutePath: string;
  relativePath: string;
  fileName: string;
  documentType: string;
  updatedAt: string;
}) {
  const previewRef = useRef<HTMLElement>(null);
  const rawUrl = `/api/files/${encodeURIComponent(id)}/raw`;

  const enterFullscreen = async () => {
    if (previewRef.current?.requestFullscreen) await previewRef.current.requestFullscreen();
  };

  return (
    <section className={`file-preview file-preview-${format}`} ref={previewRef}>
      <div className="file-preview-actions">
        <DocumentInfoPopover
          format={format}
          documentType={documentType}
          updatedAt={updatedAt}
          portalContainer={previewRef}
        />
        <button type="button" onClick={enterFullscreen}>
          <ArrowsOutSimpleIcon size={16} weight="bold" aria-hidden="true" />
          全屏
        </button>
        <FileActionsMenu
          id={id}
          rawUrl={rawUrl}
          absolutePath={absolutePath}
          relativePath={relativePath}
          fileName={fileName}
        />
      </div>

      {format === 'markdown' ? <MarkdownDocument source={source ?? ''} /> : null}
      {format === 'html' && renderMode === 'sandbox' ? (
        <iframe className="file-preview-frame" title={title} allow="clipboard-write" src={rawUrl} />
      ) : null}
      {format === 'pdf' ? (
        <iframe className="file-preview-frame" title={title} src={rawUrl} />
      ) : null}
      {format === 'csv' ? <CsvPreview id={id} source={source ?? ''} /> : null}
      {format === 'image' ? <img className="file-preview-image" src={rawUrl} alt={title} /> : null}
      {format === 'audio' ? <audio className="file-preview-media" controls src={rawUrl} /> : null}
      {format === 'video' ? <video className="file-preview-media" controls src={rawUrl} /> : null}
      {format === 'excalidraw' ? <ExcalidrawPreview source={source ?? ''} title={title} /> : null}
      {['json', 'text'].includes(format) ? (
        <CodePreview source={source ?? ''} format={format} />
      ) : null}
    </section>
  );
}

function CsvPreview({ source }: { id: string; source: string }) {
  return <GenericCsvTable source={source} />;
}

type CsvTableRow = Record<string, string> & { key: string };

const numericColumns = new Set([
  'Ranking',
  'Change',
  'Popularity',
  'Difficulty',
  'Apps in Ranking',
]);
const filterableColumnPattern =
  /^(负责人|外链类型|价格|提交状态|结果分类|页面类型|来源|能否提交|状态|分类)$/;
const numericColumnPattern =
  /^(DR|DR（|月流量|自然搜索占比|Semrush|Ranking|Change|Popularity|Difficulty|Apps in Ranking)/;

function getCsvColumnWidth(header: string) {
  if (/^(DR|价格|提交状态|结果分类|负责人)$/.test(header)) return 104;
  if (/(地址|主页|URL|链接)/i.test(header)) return 230;
  if (/(介绍|说明|选项|要求|信号|标记|备注)/.test(header)) return 260;
  return 148;
}

function extractLinkUrl(value: string) {
  const trimmedValue = value.trim();
  if (/^mailto:/i.test(trimmedValue)) return trimmedValue;

  const matchedUrl = value.match(/https?:\/\/[^\s<>"'（）]+/)?.[0] ?? '';
  if (matchedUrl) return matchedUrl.replace(/[.,;，。；]+$/, '');

  const bareDomain =
    value
      .trim()
      .match(
        /^(?:www\.)?(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,}(?:\/[^\s<>"'（）]*)?/i,
      )?.[0] ?? '';
  return bareDomain ? `https://${bareDomain.replace(/[.,;，。；]+$/, '')}` : '';
}

function toSortableNumber(value: string) {
  const parsed = Number(String(value).replace(/[^\d.-]/g, ''));
  return Number.isFinite(parsed) ? parsed : Number.NEGATIVE_INFINITY;
}

function compareNumericValues(left: string, right: string) {
  const leftNumber = toSortableNumber(left);
  const rightNumber = toSortableNumber(right);
  if (leftNumber === rightNumber) return 0;
  return leftNumber - rightNumber;
}

function GenericCsvTable({ source }: { source: string }) {
  const { columns, dataSource, scrollWidth } = useMemo(() => {
    const rows = Papa.parse<string[]>(source, { skipEmptyLines: true }).data;
    const [headers = [], ...body] = rows;
    const data = body.map((row, rowIndex) => {
      const record: CsvTableRow = { key: String(rowIndex) };
      headers.forEach((_, columnIndex) => {
        record[`column-${columnIndex}`] = row[columnIndex] ?? '';
      });
      return record;
    });

    const homepageIndex = headers.findIndex((header) => header.trim() === '外链主页');
    const homepageDataIndex = homepageIndex >= 0 ? `column-${homepageIndex}` : '';

    const tableColumns: TableColumnsType<CsvTableRow> = headers.map((rawHeader, index) => {
      const header = rawHeader || `列 ${index + 1}`;
      const dataIndex = `column-${index}`;
      const width = getCsvColumnWidth(header);
      const filterValues = filterableColumnPattern.test(header)
        ? [...new Set(data.map((record) => record[dataIndex]).filter(Boolean))].sort()
        : [];

      return {
        dataIndex,
        ellipsis: { showTitle: true },
        filters:
          filterValues.length > 1 && filterValues.length <= 20
            ? filterValues.map((value) => ({ text: value, value }))
            : undefined,
        fixed: index < 2 ? 'left' : undefined,
        key: dataIndex,
        onFilter:
          filterValues.length > 1 ? (value, record) => record[dataIndex] === value : undefined,
        sorter: numericColumnPattern.test(header)
          ? (left, right) => compareNumericValues(left[dataIndex], right[dataIndex])
          : undefined,
        title: header,
        width,
        render: (value: string, record: CsvTableRow) => {
          if (!value) {
            return <span className="account-table-empty">—</span>;
          }

          const isExternalLinkName = header === '外链名称';
          const isDirectLinkColumn = header === '提交地址' || header === '外链主页';
          const href = isExternalLinkName
            ? extractLinkUrl(record[homepageDataIndex] ?? '')
            : isDirectLinkColumn
              ? extractLinkUrl(value)
              : '';

          if (href) {
            return (
              <a
                className="blog-platform-link file-csv-cell"
                href={href}
                rel="noreferrer"
                target="_blank"
                title={isExternalLinkName ? `${value} · ${href}` : value}
              >
                {value}
              </a>
            );
          }

          return (
            <span className="file-csv-cell" title={value}>
              {value}
            </span>
          );
        },
      };
    });

    return {
      columns: tableColumns,
      dataSource: data,
      scrollWidth: tableColumns.reduce((total, column) => total + Number(column.width || 148), 0),
    };
  }, [source]);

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
      <div className="file-csv-table account-table-shell mini-table-shell not-prose">
        <div className="account-table-guide">
          <span>
            {dataSource.length} 条 · {columns.length} 列
          </span>
          <span>支持筛选、排序与横向滚动</span>
        </div>
        <Table<CsvTableRow>
          columns={columns}
          dataSource={dataSource}
          pagination={{
            defaultPageSize: 50,
            pageSizeOptions: [20, 50, 100],
            showLessItems: true,
            showSizeChanger: true,
            showTotal: (total) => `共 ${total} 条`,
            size: 'small',
          }}
          rowKey="key"
          scroll={{ x: scrollWidth }}
          size="small"
          sticky
          tableLayout="fixed"
        />
      </div>
    </ConfigProvider>
  );
}

function KeywordSnapshotTable({ source }: { source: string }) {
  const { columns, dataSource } = useMemo(() => {
    const rows = Papa.parse<string[]>(source, { skipEmptyLines: true }).data;
    const [headers = [], ...body] = rows;
    const data = body.map((row, rowIndex) => {
      const record: CsvTableRow = { key: String(rowIndex) };
      headers.forEach((header, columnIndex) => {
        record[header] = row[columnIndex] ?? '';
      });
      return record;
    });

    const tableColumns: TableColumnsType<CsvTableRow> = headers.map((header, index) => ({
      dataIndex: header,
      fixed: index === 0 ? 'left' : undefined,
      key: header,
      sorter: numericColumns.has(header)
        ? (left, right) => Number(left[header] || 0) - Number(right[header] || 0)
        : undefined,
      title: header,
      width:
        header === 'App Name'
          ? 220
          : header === 'Keyword'
            ? 190
            : header === 'Last Update'
              ? 210
              : ['Note', 'Tags'].includes(header)
                ? 160
                : numericColumns.has(header)
                  ? 118
                  : 130,
      render: (value: string) => value || <span className="account-table-empty">—</span>,
    }));

    return { columns: tableColumns, dataSource: data };
  }, [source]);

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
      <div className="keyword-snapshot-table account-table-shell mini-table-shell not-prose">
        <div className="account-table-guide">
          <span>共 {dataSource.length} 条关键词记录</span>
          <span>点击数值列标题排序；表格支持横向滚动。</span>
        </div>
        <Table<CsvTableRow>
          columns={columns}
          dataSource={dataSource}
          pagination={{
            defaultPageSize: 20,
            pageSizeOptions: [20, 50],
            showSizeChanger: true,
            showTotal: (total) => `共 ${total} 条`,
          }}
          rowKey="key"
          scroll={{ x: 2050 }}
          size="small"
          sticky
          tableLayout="fixed"
        />
      </div>
    </ConfigProvider>
  );
}

function CodePreview({ source, format }: { source: string; format: FileFormat }) {
  let value = source;
  if (format === 'json') {
    try {
      value = JSON.stringify(JSON.parse(source), null, 2);
    } catch {
      value = source;
    }
  }
  return (
    <pre className="file-code-preview">
      <code>{value}</code>
    </pre>
  );
}
