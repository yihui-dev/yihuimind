import { Checkbox } from 'antd';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

import { MarkdownAntTable } from './markdown-ant-table';

export function MarkdownDocument({
  source,
  className = '',
}: {
  source: string;
  className?: string;
}) {
  return (
    <article className={`ym-markdown ${className}`.trim()}>
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          input({ checked, type, ...props }) {
            if (type === 'checkbox') {
              return <Checkbox checked={Boolean(checked)} className="ym-task-checkbox" disabled />;
            }

            return <input checked={checked} type={type} {...props} />;
          },
          li({ className: itemClassName, node, ...props }) {
            const isTaskItem = itemClassName?.includes('task-list-item');
            const isComplete =
              isTaskItem &&
              Boolean(
                node?.children.some(
                  (child) =>
                    child.type === 'element' &&
                    child.tagName === 'input' &&
                    Boolean(child.properties.checked),
                ),
              );

            return (
              <li
                {...props}
                className={[itemClassName, isComplete ? 'ym-task-complete' : '']
                  .filter(Boolean)
                  .join(' ')}
              />
            );
          },
          table({ children }) {
            return <MarkdownAntTable>{children}</MarkdownAntTable>;
          },
        }}
      >
        {source}
      </ReactMarkdown>
    </article>
  );
}
