import { Checkbox } from 'antd';
import defaultMdxComponents from 'fumadocs-ui/mdx';
import { CodeBlock, Pre } from 'fumadocs-ui/components/codeblock';
import {
  Children,
  isValidElement,
  type ComponentPropsWithoutRef,
  type ReactElement,
  type ReactNode,
} from 'react';

import { EChartsChart } from './echarts-chart';
import { MarkdownAntTable } from './markdown-ant-table';

type DocsImageSrc =
  | ComponentPropsWithoutRef<'img'>['src']
  | { src?: string }
  | { default?: { src?: string } };

type DocsImageProps = Omit<ComponentPropsWithoutRef<'img'>, 'src'> & {
  src?: DocsImageSrc;
};

function resolveImageSrc(src: DocsImageSrc) {
  if (typeof src === 'string') return src;
  if (src && typeof src === 'object') {
    if ('src' in src && typeof src.src === 'string') return src.src;
    if ('default' in src && src.default && typeof src.default.src === 'string') {
      return src.default.src;
    }
  }
  return undefined;
}

function DocsImage({ className, src, ...props }: DocsImageProps) {
  return (
    <img
      {...props}
      src={resolveImageSrc(src)}
      className={['ym-doc-image', className].filter(Boolean).join(' ')}
    />
  );
}

function ScriptARoll({ children }: ComponentPropsWithoutRef<'span'>) {
  return (
    <span className="ym-script-a-roll">
      {'<A>'}
      {children}
      {'</A>'}
    </span>
  );
}

function TaskCheckbox({ checked, type, ...props }: ComponentPropsWithoutRef<'input'>) {
  if (type !== 'checkbox') return <input checked={checked} type={type} {...props} />;

  return <Checkbox checked={Boolean(checked)} className="ym-task-checkbox" disabled />;
}

function TaskListItem({ children, className, ...props }: ComponentPropsWithoutRef<'li'>) {
  const isTaskItem = className?.includes('task-list-item');
  const isComplete =
    isTaskItem &&
    Children.toArray(children).some(
      (child) => isValidElement<{ checked?: boolean }>(child) && Boolean(child.props.checked),
    );

  return (
    <li
      {...props}
      className={[className, isComplete ? 'ym-task-complete' : ''].filter(Boolean).join(' ')}
    >
      {children as ReactNode}
    </li>
  );
}

function extractText(node: ReactNode): string {
  if (typeof node === 'string') return node;
  if (typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(extractText).join('');
  if (isValidElement<{ children?: ReactNode }>(node)) {
    return extractText(node.props.children);
  }
  return '';
}

function isEChartsOption(source: string) {
  try {
    const option = JSON.parse(source) as Record<string, unknown>;
    return Array.isArray(option.series) && typeof option.xAxis === 'object';
  } catch {
    return false;
  }
}

function CodeBlockOrChart({ children, ...props }: ComponentPropsWithoutRef<'pre'>) {
  const code = Children.toArray(children).find(
    (child): child is ReactElement<{ className?: string; children?: ReactNode }> =>
      isValidElement<{ className?: string; children?: ReactNode }>(child),
  );
  const source = code ? extractText(code.props.children).trim() : '';

  if (code && (code.props.className?.includes('language-echarts') || isEChartsOption(source))) {
    return <EChartsChart optionSource={source} />;
  }

  return <pre {...props}>{children}</pre>;
}

function PromptBlock({ children, title }: { children: ReactNode; title: string }) {
  const source = extractText(children);

  return (
    <CodeBlock title={title}>
      <Pre
        style={{
          width: '100%',
          minWidth: 0,
          whiteSpace: 'pre-wrap',
          overflowWrap: 'anywhere',
          paddingInline: '1rem',
          lineHeight: 1.8,
        }}
      >
        <code>{source.endsWith('\n') ? source : `${source}\n`}</code>
      </Pre>
    </CodeBlock>
  );
}

export const mdxComponents = {
  ...defaultMdxComponents,
  A: ScriptARoll,
  PromptBlock,
  img: DocsImage,
  input: TaskCheckbox,
  li: TaskListItem,
  pre: CodeBlockOrChart,
  table: MarkdownAntTable,
};
