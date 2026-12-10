'use client';

import { Excalidraw } from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import { useMemo } from 'react';

type ExcalidrawSource = {
  elements?: readonly unknown[];
  appState?: Record<string, unknown>;
  files?: Record<string, unknown>;
};

export function ExcalidrawPreview({ source, title }: { source: string; title: string }) {
  const drawing = useMemo<ExcalidrawSource | null>(() => {
    try {
      return JSON.parse(source) as ExcalidrawSource;
    } catch {
      return null;
    }
  }, [source]);

  if (!drawing) {
    return <p className="file-preview-error">无法读取这个 Excalidraw 文件，请下载源文件后检查。</p>;
  }

  return (
    <div className="file-excalidraw-canvas" aria-label={`${title}画布预览`}>
      <Excalidraw
        initialData={{
          elements: drawing.elements as never,
          appState: {
            ...drawing.appState,
            viewBackgroundColor: String(drawing.appState?.viewBackgroundColor ?? '#ffffff'),
          } as never,
          files: drawing.files as never,
          scrollToContent: true,
        }}
        langCode="zh-CN"
        name={title}
        theme="light"
        viewModeEnabled
        zenModeEnabled
        UIOptions={{
          canvasActions: {
            changeViewBackgroundColor: false,
            clearCanvas: false,
            export: false,
            loadScene: false,
            saveAsImage: false,
            saveToActiveFile: false,
            toggleTheme: false,
          },
        }}
      />
    </div>
  );
}
