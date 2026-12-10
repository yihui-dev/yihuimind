---
title: Nova CLI v1.2 发布说明
description: 支持零配置 stdio MCP 桥接与本地健康自检。
---

# Nova CLI v1.2 发布说明

## 核心更新

1. **零配置 stdio MCP 模式**：自动读取 `.env.local`，省去手工生成服务令牌的步骤。
2. **结构化错误码**：所有版本冲突均返回 `currentVersion` 与最新快照，便于 Agent 自动合并重试。
3. **跨平台路径保护**：对所有工作区外符号链接与相对越界路径实施强制拦截。
