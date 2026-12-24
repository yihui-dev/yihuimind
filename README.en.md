<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./images/yihuimind-logo-dark.svg" />
  <source media="(prefers-color-scheme: light)" srcset="./images/yihuimind-logo-light.svg" />
  <img src="./images/yihuimind-logo-light.svg" alt="YihuiMind" width="320" />
</picture>

### Local-First, Agent-Native Personal Workspace

**Markdown knowledge base, mainline task board, personal timeline, approval inbox, metrics dashboard, and 22 native MCP tools — unified in one local repository.**

<p>
  <a href="./README.md">简体中文</a> ·
  <strong>English</strong>
</p>

<p>
  <a href="https://github.com/yihui-dev/yihuimind/actions/workflows/ci.yml"><img src="https://github.com/yihui-dev/yihuimind/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/Next.js-16-black" alt="Next.js 16" />
  <img src="https://img.shields.io/badge/DB-PGlite%20%7C%20PostgreSQL-2563EB" alt="PGlite or PostgreSQL" />
  <img src="https://img.shields.io/badge/MCP-22%20Tools-0F766E" alt="22 MCP Tools" />
</p>

> **Language Notice**: YihuiMind launches **Chinese-first**. A live `EN / 中` toggle is built into the sidebar, and full English UI / starter content translation is currently in **Beta (WIP)** — PRs are very welcome!

<br />

<img src="./images/yihuimind-demo.gif" alt="YihuiMind Live Demo" width="900" />

</div>

---

## Why YihuiMind?

- **Notes tools (Notion / Obsidian) were built for humans**: AI agents lack optimistic locks, dry-run previews, and audit trails when mutating your workspace.
- **Terminal agents (Claude Code / Codex / Cursor) move fast, but lack a cockpit**: You still need one clean screen to see today's priorities, review drafts, inspect project health, and browse rich local files.

**YihuiMind bridges both worlds**:

1. **Zero-install local start**: Embedded **PGlite** runs out of the box with no Docker and no `.env` file.
2. **Make it yours**: Run `pnpm workspace:init --name "YourMind"` to wipe demo records and rebrand the workspace for your own projects in seconds.
3. **Agent-safe by design**: 22 native MCP tools backed by optimistic locking (`expectedVersion`), idempotency keys (`idempotencyKey`), `SAVEPOINT` dry-run previews, and immutable `change_events` audit logs.
4. **Local-first security**: Both `pnpm dev` and `pnpm start` bind exclusively to `127.0.0.1` and reject forged `Host` headers.

---

## 30-Second Quickstart

Requires **Node.js 22+** and **pnpm 10+**.

```bash
git clone https://github.com/yihui-dev/yihuimind.git
cd yihuimind
pnpm install
pnpm dev
```

Open **`http://localhost:4400`** in your browser (port taken? run `YIHUIMIND_PORT=4500 pnpm dev`). On first boot, YihuiMind automatically initializes embedded PGlite at `.yihuimind-data/pgdata`, applies all migrations, and seeds a starter workspace.

### Keep Your Copy Private

Your notes and plans live in `content/` and `src/data/` and are committed to Git. **A direct fork of this repository is public.** Use **Use this template → Create a new repository → Private** instead, or simply keep it on your machine. Put secrets in the Git-ignored `.env.local`.

### Rebrand for Yourself

Customize brand name, modules, timezone, skills, and project presets in [`yihuimind.config.ts`](./yihuimind.config.ts), or run:

```bash
pnpm workspace:init --name "AlexMind" --project "My SaaS" --slug "my-saas" --timezone "America/Los_Angeles" --yes
```

---

## Architecture Overview

<div align="center">
  <img src="./images/yihuimind-overview.svg" alt="YihuiMind Architecture Overview" width="900" />
</div>

---

## Connect Your AI Agent via MCP

Print ready-to-paste configs for **Claude Code**, **Cursor**, **Claude Desktop**, and **OpenAI Codex CLI**:

```bash
pnpm mcp:print-config
```

```bash
# Example for Claude Code
claude mcp add yihuimind -- pnpm --dir "/path/to/yihuimind" mcp:stdio
```

---

## Sync Your X Bookmarks

The bundled browser extension ([`extensions/x-bookmarks`](./extensions/x-bookmarks)) archives your X bookmarks locally, searchable at `/x-bookmarks` and readable by your agents. Load the folder via `chrome://extensions` → Developer mode → **Load unpacked**, keep `pnpm dev` running, and start a sync from your X Bookmarks page.

Data stays in the Git-ignored `.yihuimind-data/` folder. The extension reads X's private web endpoint rather than the official API, so it may break and carries some account risk. See its [README](./extensions/x-bookmarks/README.md) first.

---

## Database, Media Storage & Security

- **Database**: Defaults to local embedded **PGlite** (`.yihuimind-data/pgdata`). Switch to **PostgreSQL** anytime by setting `DATABASE_URL=postgresql://...` (or running `pnpm db:up && pnpm db:setup`).
- **Heavy Media**: Large videos, screenshots, and marketing assets belong in the Git-ignored [`media/`](./media/README.md) directory (with HTTP `Range` 206 streaming), or optionally offload to **Cloudflare R2 / S3** via `R2_*` env vars.
- **Security**: Loopback-only binding (`127.0.0.1`) by default; public deployments must use `YIHUIMIND_AUTH_MODE=token` + SHA-256 `YIHUIMIND_SERVICE_TOKENS` (or Cloudflare Access). Read [`SECURITY.md`](./SECURITY.md).

---

## Contributing & License

See [`CONTRIBUTING.md`](./CONTRIBUTING.md) and run `pnpm check` before opening a PR.  
Licensed under the [MIT License](./LICENSE).
