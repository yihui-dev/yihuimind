'use client';

export default function WorkspaceError({ reset }: { error: Error; reset: () => void }) {
  return (
    <main
      style={{
        padding: 36,
        color: 'var(--ym-ink)',
        background: 'var(--ym-paper)',
        minHeight: '100vh',
      }}
    >
      <h1 style={{ fontSize: 22 }}>暂时无法读取工作台</h1>
      <p>服务没有返回最新数据，请稍后重试。</p>
      <button
        type="button"
        onClick={reset}
        style={{ padding: '9px 16px', border: '1px solid var(--ym-border, #ddd)', borderRadius: 7 }}
      >
        重新读取
      </button>
    </main>
  );
}
