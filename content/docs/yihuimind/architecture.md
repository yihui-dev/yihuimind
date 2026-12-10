---
title: 架构与设计原则
description: 通用引擎、本地文件与安全状态层的三层解耦设计。
---

# 架构与设计原则

YihuiMind 把「人类阅读体验」与「Agent 协议安全」统一在三层清晰结构中：

| 层级 | 位置 | 职责 |
| --- | --- | --- |
| **配置层** | `yihuimind.config.ts` + `.env.local` | 品牌、时区、模块开关、项目与账号元数据 |
| **知识资产层** | `content/docs/` + `content/skills/` | 纯文本 Markdown/MDX、Excalidraw、CSV、Skill 定义，天然兼容 Git & Obsidian |
| **状态与协议层** | PostgreSQL + `src/lib/platform/` | 乐观锁状态机、中文 GIN 全文检索、幂等审计日志、HTTP & stdio MCP |

## 内置 ECharts 代码块渲染示例

在任意 Markdown / MDX 文档中直接写 `echarts` JSON 代码块即可实时渲染交互图表：

```echarts
{
  "tooltip": { "trigger": "axis" },
  "xAxis": { "type": "category", "data": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] },
  "yAxis": { "type": "value" },
  "series": [
    { "name": "Tasks Shipped", "type": "line", "smooth": true, "data": [3, 5, 4, 7, 6, 4, 8] },
    { "name": "Docs Indexed", "type": "bar", "data": [2, 3, 2, 4, 3, 2, 5] }
  ]
}
```
