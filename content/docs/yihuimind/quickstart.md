---
title: 30 秒快速开始
description: 零依赖本机启动 YihuiMind（内置 PGlite），并支持一行切换 Docker / PostgreSQL 与接入 MCP。
---

# 30 秒快速开始

## 1. 零配置本机启动（默认 PGlite 模式）

无需安装 Docker 或 PostgreSQL，克隆仓库后两行命令即可跑通：

```bash
pnpm install
pnpm dev
```

首次启动会自动完成：
- 在本地 `.yihuimind-data/pgdata` 初始化嵌入式 PostgreSQL（PGlite）
- 自动执行 7 份版本化 SQL 迁移
- 自动导入干净的示例项目、文档索引、周主线任务、营销排期与指标快照

打开 `http://localhost:4400` 即可进入 YihuiMind。

## 2. 接入 Claude Code / Cursor / Codex（原生 MCP）

在任意支持 MCP 的客户端中加入以下配置，无需额外配置数据库或令牌：

```json
{
  "mcpServers": {
    "yihuimind": {
      "command": "pnpm",
      "args": ["--dir", "/absolute/path/to/yihuimind", "mcp:stdio"]
    }
  }
}
```

无论本地 Web 服务是否开启，MCP 都会自动协调（Web 在线时通过本机临时安全桥接实时同步，Web 离线时直连本地 PGlite 并在调用后释放锁）。

## 3. 可选：切换到 Docker Compose / 外部 PostgreSQL

如果你需要多设备访问、VPS 自托管或接入云端 PostgreSQL（如 Supabase / Neon），只需配置 `DATABASE_URL` 即可无缝切换：

```bash
cp .env.example .env.local
# 在 .env.local 中取消 DATABASE_URL=postgresql://yihuimind:yihuimind@127.0.0.1:5432/yihuimind 注释
docker compose up -d postgres
pnpm db:setup
pnpm dev
```

## 4. 自定义你的工作台

打开根目录的 `yihuimind.config.ts`，即可一站式修改：

- 品牌名称与时区
- 启用的可选模块（`inbox`、`skills`、`marketing`、`dashboard`、`xBookmarks`）
- 主线看板分类与关键词
- 时间线项目配色、项目看板追踪列表与营销账号
