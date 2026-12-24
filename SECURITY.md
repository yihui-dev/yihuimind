# Security Policy / 安全策略

## Local-First Security Model / 本机优先安全模型

YihuiMind is designed primarily as a **local-first personal workspace** bound to `127.0.0.1:4400` by default.

### Built-in Guardrails / 内置安全护栏

1. **Loopback-only binding by default (`pnpm dev` & `pnpm start`)**:
   - Both `pnpm dev` and `pnpm start` bind exclusively to `127.0.0.1` (never `0.0.0.0`), preventing accidental LAN or public exposure.
   - `scripts/platform/local-start.mjs` refuses to start if a non-loopback `YIHUIMIND_HOST` is combined with `YIHUIMIND_AUTH_MODE=none` unless `YIHUIMIND_ALLOW_OPEN_NON_LOCAL=true` is explicitly set.
2. **Host-header spoofing protection**:
   - `YIHUIMIND_AUTH_MODE=none` is ONLY accepted when the server itself is bound to loopback (`YIHUIMIND_BIND_HOST` / `HOSTNAME` is `127.0.0.1`, `localhost`, or `::1`, or running via the loopback proxy) **and** no untrusted proxy forwarding headers (`X-Forwarded-For`, `X-Forwarded-Host`, `Forwarded`, `X-Real-IP`, `CF-Connecting-IP`) are present.
   - Forging `Host: localhost:4400` from another host on a LAN or public interface cannot bypass authentication.
3. **Fail-closed container image (`Dockerfile`)**:
   - The Docker image does **not** set `YIHUIMIND_AUTH_MODE=none` or `YIHUIMIND_ALLOW_OPEN_NON_LOCAL`.
   - `docker-compose.yml` publishes the app **only** to `127.0.0.1:4400:3000`. If you expose YihuiMind to a LAN or public internet, you **must** set `YIHUIMIND_AUTH_MODE=token` + `YIHUIMIND_SERVICE_TOKENS` (or Cloudflare Access) and remove `YIHUIMIND_ALLOW_OPEN_NON_LOCAL`.
4. **Website vs. MCP identity isolation**:
   - Browser session cookies or loopback proxy headers cannot authorize `/mcp` or `/api/platform/invoke`. Machine calls require an independent SHA-256 hashed Bearer token (`YIHUIMIND_SERVICE_TOKENS`).
5. **Owner-only local bridge**:
   - In local PGlite mode, `pnpm dev` writes a short-lived ephemeral loopback token to `.yihuimind-data/runtime.json` with mode `0600` and removes it on exit.
6. **Agent write safety**:
   - Mutating MCP tools enforce optimistic locking (`expectedVersion`), idempotency keys (`idempotencyKey`), `SAVEPOINT` dry-run previews, and immutable audit logs (`change_events`).
7. **Media path protection**:
   - Local media serving (`/api/assets/local/...`, `/api/local-media`) blocks path traversal, sensitive dotfiles (`.env`, `.git`, `.ssh`), and escaping symlinks.
8. **X bookmarks extension**:
   - `/api/x-bookmarks` accepts writes only over loopback from a browser-extension origin (or this workspace itself) carrying a custom header; other websites and other local ports are rejected. Data is stored in the Git-ignored `.yihuimind-data/`.

### Self-Hosting Checklist / 公网自托管必做清单

When deploying YihuiMind beyond `127.0.0.1`:
1. Set `YIHUIMIND_AUTH_MODE=token` (or configure Cloudflare Access `YIHUIMIND_ACCESS_*`) and **never** set `YIHUIMIND_ALLOW_OPEN_NON_LOCAL=true` on a publicly reachable port.
2. Store only SHA-256 hex digests in `YIHUIMIND_SERVICE_TOKENS` — never plaintext secrets.
3. Never commit `.env.local`, `.yihuimind-data/`, or `media/` to a public repository.
4. Serve behind HTTPS and set `YIHUIMIND_ALLOWED_ORIGINS` and `YIHUIMIND_PUBLIC_URL`.

## Reporting a Vulnerability / 漏洞上报

Please avoid posting exploitable details in public issues. Open a private GitHub Security Advisory on `yihui-dev/yihuimind` with reproduction steps and impact assessment.
