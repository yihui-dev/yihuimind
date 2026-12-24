<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./images/yihuimind-logo-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./images/yihuimind-logo-light.svg" />
  <img src="./images/yihuimind-logo-light.svg" alt="YihuiMind" width="320" />
</picture>

### 本地优先、Agent 原生（Agent-Native）的个人项目工作台

**把 Markdown 知识库、周主线看板、个人时间线、每日拍板箱、指标看板与 22 个原生 MCP 工具合为一体。**  
让人拥有清晰的全局驾驶舱，让 Claude Code / Codex / Cursor 在安全护栏内直接协作。

<p>
  <strong>简体中文</strong> ·
  <a href="./README.en.md">English</a>
</p>

<p>
  <a href="https://github.com/yihui-dev/yihuimind/actions/workflows/ci.yml"><img src="https://github.com/yihui-dev/yihuimind/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/Next.js-16-black" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/DB-PGlite%20%7C%20PostgreSQL-2563EB" alt="PGlite or PostgreSQL" />
  <img src="https://img.shields.io/badge/MCP-22%20Tools-0F766E" alt="22 MCP Tools" />
</p>

<br />

<img src="./images/yihuimind-demo.gif" alt="YihuiMind 实机演示" width="900" />

</div>

---

## 为什么做 YihuiMind？

如果你每天同时用 **Claude Code / OpenAI Codex / Cursor** 推进多个独立项目、文档和内容，大概率遇到过同一个断层：

- **传统笔记软件（Notion / Obsidian）是给人写的**：AI Agent 读写缺乏版本锁、干跑预览和审计日志，一不小心就会把人写好的内容覆写掉。
- **纯命令行 Agent 干活很快，但没有「全局驾驶舱」**：今天主线做到哪了、有哪些草稿等你拍板、这周交付了哪些版本、项目流量有没有异动，全散落在不同终端会话里。

**YihuiMind 把「人的可视化驾驶舱」和「AI Agent 的安全协议层」放在同一个本地仓库里**：

- **零安装开箱即用**：内置嵌入式 **PGlite（PostgreSQL WASM）**，无需安装 Docker 或配置 `.env`，`pnpm install && pnpm dev` 30 秒直接跑起来。
- **一份能直接改的模板**：YihuiMind 源自作者每天在用的个人工作台。复制一份到自己的仓库，运行一条 `pnpm workspace:init --name "YourMind"`，一键清空演示数据并改成你自己的名字与项目。
- **原生 MCP + 生产级写保护**：内置 22 个 MCP 工具，所有写入强制校验**乐观锁（`expectedVersion`）**、**幂等键（`idempotencyKey`）**、**`SAVEPOINT` 干跑预览**与**完整审计日志**。

---

## 实机界面一览

<table>
  <tr>
    <td width="50%">
      <strong>首页驾驶舱（<code>/</code>）</strong><br />
      一眼掌握昨日流量、今日主线待办、待拍板提案、近期文档与项目目录。<br /><br />
      <img src="./images/demo-home.png" alt="YihuiMind 首页驾驶舱" />
    </td>
    <td width="50%">
      <strong>主线周看板（<code>/board</code>）</strong><br />
      按周拖拽排期、自动识别工作/个人归属，并与 Agent 通过 MCP 实时双向同步。<br /><br />
      <img src="./images/demo-board.png" alt="YihuiMind 主线周看板" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>多格式知识库（<code>/docs</code>）</strong><br />
      支持 Markdown / MDX、ECharts 图表、Excalidraw 白板、CSV 筛选表与浏览器倍速朗读。<br /><br />
      <img src="./images/demo-docs.png" alt="YihuiMind 多格式知识库" />
    </td>
    <td width="50%">
      <strong>内置白板与数据视图</strong><br />
      直接预览仓库里的 <code>.excalidraw</code> 白板与 <code>.csv</code> 数据表，并可一键用 Obsidian / Cursor 打开。<br /><br />
      <img src="./images/demo-whiteboard.png" alt="YihuiMind Excalidraw 白板预览" />
    </td>
  </tr>
  <tr>
    <td width="50%">
      <strong>个人时间线（<code>/timeline</code>）</strong><br />
      按日历与时间流沉淀你和 Agent 交付的每一个版本、文档、节点与灵感。<br /><br />
      <img src="./images/demo-timeline.png" alt="YihuiMind 个人时间线" />
    </td>
    <td width="50%">
      <strong>项目指标看板（<code>/dashboard</code>）</strong><br />
      统一查看多项目流量趋势、Search Console 数据与营销动作热力图。<br /><br />
      <img src="./images/demo-dashboard.png" alt="YihuiMind 项目指标看板" />
    </td>
  </tr>
</table>

> **关于语言**：当前首发版本以 **简体中文** 为主语言；侧边栏左下角提供 `EN / 中` 实时切换，英文界面目前处于 **Beta（持续完善中）**，欢迎通过 PR 一起补全翻译。

---

## 30 秒快速开始（零 Docker / 零 `.env`）

需要 **Node.js 22+** 和 **pnpm 10+**。

```bash
git clone https://github.com/yihui-dev/yihuimind.git
cd yihuimind
pnpm install
pnpm dev
```

浏览器打开 **`http://localhost:4400`** 即可直接体验！端口被占用时用 `YIHUIMIND_PORT=4500 pnpm dev`。首次启动会自动在 `.yihuimind-data/pgdata` 初始化本地 PGlite 数据库、执行全部迁移并写入完整演示工作区。

### 或者，把下面这句话直接发给你的 AI Agent

> 帮我把 `https://github.com/yihui-dev/yihuimind` 克隆到 `~/yihuimind`，执行 `pnpm install` 和 `pnpm mcp:print-config` 帮我接好 MCP，再运行 `pnpm dev` 让我打开 `http://localhost:4400`。

---

## 存到你自己的仓库（一定选私有）

你写的笔记、录音和计划都会存进 `content/` 与 `src/data/`，跟着 Git 一起提交。**直接点 Fork 得到的仓库是公开的，所有人都能看到。** 请这样做：

1. 点仓库右上角 **Use this template → Create a new repository**
2. 可见性选 **Private**
3. 克隆你自己的仓库，再开始写内容

只在本机用、不推送到 GitHub，也完全可以。密钥放 `.env.local`，它不会进 Git。

---

## 改成你自己的名字

YihuiMind 的所有品牌名、模块开关、时区、时间线分类和项目预设都集中在一个文件里：**[`yihuimind.config.ts`](./yihuimind.config.ts)**。

体验完演示数据后，先停掉 `pnpm dev`，再运行一条命令清空演示内容，初始化成你自己的工作台（会删掉示例文档和本地数据库，开始写自己的内容后不要再运行）：

```bash
pnpm workspace:init \
  --name "AlexMind" \
  --project "My SaaS" \
  --slug "my-saas" \
  --timezone "Asia/Shanghai" \
  --yes
```

也可以随时直接编辑 [`yihuimind.config.ts`](./yihuimind.config.ts) 自定义品牌名、开关可选模块（`inbox` / `skills` / `marketing` / `dashboard` / `xBookmarks`）、配置默认入口 Skill 和时间线分类。

---

## 架构全景

<div align="center">
  <img src="./images/yihuimind-overview-zh.svg" alt="YihuiMind 架构全景图" width="900" />
</div>

- **人机双入口**：浏览器操作驾驶舱，AI Agent 通过 `stdio` 或 `Streamable HTTP` 接入同一套服务层。
- **三层解耦**：
  1. **通用引擎层**（`src/`）：所有页面、API、MCP 工具与安全护栏，不含任何个人硬编码。
  2. **本地内容层**（`content/`、`src/data/`、`media/`）：纯 Markdown / Excalidraw / CSV 文件，天然适配 Git、Obsidian 与本地大素材隔离。
  3. **结构化状态层**（PGlite / PostgreSQL）：管理任务、排期、指标、回收站、同步队列与不可变审计日志（`change_events`）。

---

## 接入你的 AI Agent（22 个原生 MCP 工具）

执行一条命令，直接打印适用于 **Claude Code**、**Cursor**、**Claude Desktop** 和 **OpenAI Codex CLI** 的即用配置：

```bash
pnpm mcp:print-config
```

以 **Claude Code** 为例：

```bash
claude mcp add yihuimind -- pnpm --dir "/你的路径/yihuimind" mcp:stdio
```

本地 PGlite 模式下，`pnpm mcp:stdio` 会自动探测运行中的 `pnpm dev` 并通过本机仅当前用户可读（`0600`）的桥接令牌无缝写入——**Agent 刚建好的任务或时间线，刷新网页立刻就能看到**，零文件锁冲突。

<details>
<summary>查看内置的 22 个 MCP 工具清单</summary>

| 分类 | 工具 |
| --- | --- |
| **项目** | `list_projects`、`get_project`、`update_project`、`set_project_archived` |
| **主线看板** | `list_mainline_tasks`、`create_mainline_task`、`update_mainline_task`、`delete_mainline_task` |
| **时间线** | `list_timeline_entries`、`add_timeline_entry` |
| **知识库** | `search_documents`、`register_document` |
| **大素材** | `upload_static_asset`（自动存本地 `media/` 或 Cloudflare R2 / S3） |
| **营销排期** | `list_marketing_posts`、`get_marketing_post`、`create_marketing_post`、`update_marketing_post`、`reschedule_marketing_posts`、`record_published_action` |
| **指标与同步** | `query_metrics`、`get_sync_status`、`reconcile_sync` |

</details>

---

## 把 X 收藏同步进知识库

仓库自带一个浏览器插件（[`extensions/x-bookmarks`](./extensions/x-bookmarks)），把你在 X 上收藏的帖子存进本机，在 `/x-bookmarks` 里搜索和筛选，Agent 也能直接读取。

1. Chrome 打开 `chrome://extensions`，开启「开发者模式」，加载 `extensions/x-bookmarks` 文件夹
2. 保持 `pnpm dev` 运行，打开 X 的 Bookmarks 页面，点插件开始同步

收藏只存在本机的 `.yihuimind-data/`，不会进 Git。插件读取的是 X 网页接口，不是官方 API，存在失效和账号风险，使用前请看[完整说明](./content/docs/yihuimind/x-bookmarks.md)。

---

## 数据库选型：零依赖本机 ↔ 生产级 PostgreSQL

同一个代码库、同一套 SQL 迁移，通过一个环境变量无缝切换：

| 模式 | 适用场景 | 怎么启用 |
| --- | --- | --- |
| **本地 PGlite（默认）** | 个人本机使用、零依赖尝鲜 | 什么都不用配，直接 `pnpm dev` |
| **Docker Compose PostgreSQL** | 长期多终端并发、团队/多 Agent 重度读写 | `cp .env.example .env.local` → 取消注释 `DATABASE_URL` → `pnpm db:up && pnpm db:setup && pnpm dev` |
| **自托管云端部署** | VPS / Dokploy / 云数据库 | 配置 `DATABASE_URL` + `YIHUIMIND_AUTH_MODE=token` + `YIHUIMIND_SERVICE_TOKENS` |

```bash
# 本地 Docker Compose 一键启动完整服务（仅绑定 host 127.0.0.1:4400）
docker compose --profile full up -d --build
```

---

## 大素材隔离与可选 Cloudflare R2 / S3

录屏、大视频、高清截图、设计原图不应该塞进 Git 仓库。YihuiMind 开箱提供双模式静态素材管理：

- **默认纯本地模式**：所有大文件放在 Git 忽略的 [`media/`](./media/README.md)（`videos/`、`screenshots/`、`marketing/`、`uploads/`），支持 HTTP `Range` 206 视频流畅拖动播放，且严格拦截路径穿越与符号链接逃逸。
- **可选 Cloudflare R2 / S3 模式**：在 `.env.local` 中填入 `R2_*` 变量后，`/api/assets/upload`、`pnpm asset:upload`、`pnpm asset:offload` 与 MCP 工具 `upload_static_asset` 会自动走零依赖 AWS SigV4 直传云端。

---

## 本机优先安全模型

默认即可安心在本机长期运行，完整安全边界见 [`SECURITY.md`](./SECURITY.md)：

- **默认仅监听 `127.0.0.1`**：无论是 `pnpm dev` 还是 `pnpm start`，均强制绑定本机回环地址，不会意外暴露到局域网。
- **拒绝伪造 `Host` 头绕过**：`YIHUIMIND_AUTH_MODE=none` 仅在服务端真实绑定本机回环且无外部代理头时生效；监听非本机网卡时启动脚本会直接拒绝无鉴权启动。
- **Docker 镜像默认 Fail-Closed**：`Dockerfile` 不开启免登录；若部署到公网 VPS，**必须**配置 `YIHUIMIND_AUTH_MODE=token` 与 SHA-256 哈希后的 `YIHUIMIND_SERVICE_TOKENS`（或 Cloudflare Access）。

---

## 常用命令

```bash
pnpm dev                # 启动本机开发服（默认 127.0.0.1:4400）
pnpm build && pnpm start # 生产构建并在 127.0.0.1:4400 启动
pnpm check              # 一次性跑完：文档生成 + 类型检查 + Biome 格式检查 + 隐私扫描 + 本地单测
pnpm test:platform      # 跑全量平台集成测试（PostgreSQL + PGlite）
pnpm format             # 使用 Biome 格式化代码
pnpm workspace:init     # 清空示例数据并改成你自己的工作台名称与项目
pnpm mcp:print-config   # 打印 Claude Code / Cursor / Codex 的 MCP 配置
pnpm doc:add            # 快速新建并登记一篇 Markdown 文档
pnpm ext:firefox        # 生成 Firefox 版 X 收藏同步插件
pnpm asset:upload       # 上传素材到本地 media/ 或 Cloudflare R2 / S3
```

---

## 后续路线图（Roadmap）

- [ ] **英文界面完整化**：补全各子页面的英文文案与英文示例工作区
- [ ] **UI 组件库统一**：收敛 `antd` 与 `base-ui` 为单一轻量组件体系
- [ ] **插件化扩展**：将营销看板、指标看板拆分为独立可插拔模块
- [ ] **单命令脚手架**：推出 `npx create-yihuimind` 一键创建个人工作台

---

## 参与贡献 & 协议

欢迎提交 Issue、翻译补全与 PR！贡献前请先阅读 [`CONTRIBUTING.md`](./CONTRIBUTING.md) 并确保 `pnpm check` 通过。

本项目采用 [MIT License](./LICENSE) 开源。
