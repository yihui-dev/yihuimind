import Link from 'next/link';
import type { ReactNode } from 'react';

import type { KanbanColumn } from '@/lib/kanban';

function getColumnStatus(title: string) {
  const name = title.trim().toLowerCase();
  if (['待开发', '待办', 'todo', 'to do', 'backlog'].includes(name)) return 'todo';
  if (['执行中', '进行中', 'in progress', 'doing'].includes(name)) return 'doing';
  if (['已完成', '完成', 'done', 'complete', 'completed'].includes(name)) return 'done';
  return 'neutral';
}

// 粗体内部允许出现孤立的 `*`（如 `source-*/`），只有连续的 `**` 才视为闭合。
const INLINE_PATTERN =
  /(`[^`]+`)|(\[[^\]]+\]\([^\s)]+\))|(\*\*(?:[^*]|\*(?!\*))+\*\*)|(~~[^~]+~~)|(\*[^*\s][^*]*\*)/;

function renderInline(text: string, keyPrefix = 'i'): ReactNode[] {
  const nodes: ReactNode[] = [];
  let rest = text;
  let index = 0;

  while (rest.length > 0) {
    const match = rest.match(INLINE_PATTERN);
    if (!match || match.index === undefined) {
      nodes.push(rest);
      break;
    }

    if (match.index > 0) nodes.push(rest.slice(0, match.index));

    const token = match[0];
    const key = `${keyPrefix}-${index}`;
    index += 1;

    if (token.startsWith('`')) {
      nodes.push(<code key={key}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith('[')) {
      const link = token.match(/^\[([^\]]+)\]\(([^\s)]+)\)$/);
      if (link) {
        nodes.push(
          <Link href={link[2]} key={key}>
            {renderInline(link[1], key)}
          </Link>,
        );
      } else {
        nodes.push(token);
      }
    } else if (token.startsWith('**')) {
      nodes.push(<strong key={key}>{renderInline(token.slice(2, -2), key)}</strong>);
    } else if (token.startsWith('~~')) {
      nodes.push(<del key={key}>{renderInline(token.slice(2, -2), key)}</del>);
    } else {
      nodes.push(<em key={key}>{renderInline(token.slice(1, -1), key)}</em>);
    }

    rest = rest.slice(match.index + token.length);
  }

  return nodes;
}

export function KanbanBoard({ columns }: { columns: KanbanColumn[] }) {
  return (
    <div className="ym-kanban-board not-prose">
      {columns.map((column) => (
        <div
          className="ym-kanban-column"
          data-status={getColumnStatus(column.title)}
          key={column.title}
        >
          <div className="ym-kanban-column-header">
            <span>{column.title}</span>
            <span className="ym-kanban-column-count">{column.cards.length}</span>
          </div>
          <div className="ym-kanban-column-body">
            {column.cards.length === 0 ? (
              <div className="ym-kanban-empty">暂无卡片</div>
            ) : (
              column.cards.map((card, index) => (
                <div
                  className={['ym-kanban-card', card.checked ? 'ym-kanban-card-done' : '']
                    .filter(Boolean)
                    .join(' ')}
                  key={`${column.title}-${index}`}
                >
                  {renderInline(card.text, `${column.title}-${index}`)}
                </div>
              ))
            )}
          </div>
        </div>
      ))}
    </div>
  );
}
