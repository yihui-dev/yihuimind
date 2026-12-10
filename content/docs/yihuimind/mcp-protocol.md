---
title: 原生 MCP 协作协议
description: 乐观锁、幂等键、preview 干跑与审计日志如何让 AI 安全协作。
---

# 原生 MCP 协作协议

YihuiMind 同时提供 **Local stdio MCP**（`pnpm mcp:stdio`）与 **Streamable HTTP MCP**（`POST /mcp`），内置 20+ 工具。

## 安全写入四大铁律

1. **乐观版本锁（`expectedVersion`）**：所有更新必须带当前版本号（新建传 `0`），防止并发 Agent 覆盖人类刚改完的看板或排期。
2. **幂等键（`idempotencyKey`）**：网络抖动或 Agent 重试不会产生重复任务或重复排期。
3. **干跑预览（`preview: true`）**：借助 PostgreSQL `SAVEPOINT` 执行真实校验后自动回滚，让 Agent 先给人类看 diff 再落库。
4. **发布证据门禁（`record_published_action`）**：禁止把草稿直接硬改成 `published`，必须提交真实公开 URL 与核验时间戳。

## 核心 MCP 工具一览

| 分类 | 工具名 | 说明 |
| --- | --- | --- |
| **主线看板** | `list_mainline_tasks` / `create_mainline_task` / `update_mainline_task` / `delete_mainline_task` | 按周/日期/状态读写每日主线任务 |
| **文档与检索** | `search_documents` / `register_document` | 中英文 GIN 全文检索 + 一键登记本地文档 |
| **时间线** | `list_timeline_entries` / `add_timeline_entry` | 记录版本上线、里程碑与 Agent 工作轨迹 |
| **项目管理** | `list_projects` / `get_project` / `update_project` / `set_project_archived` | 查询与维护项目目录与归档状态 |
| **内容排期** | `list_marketing_posts` / `create_marketing_post` / `update_marketing_post` / `reschedule_marketing_posts` / `record_published_action` | 多平台排期管理、批量改期与撤销 |
| **指标与同步** | `query_metrics` / `get_sync_status` / `reconcile_sync` | 查询标准化指标与核对同步冲突 |
