# Contributing to YihuiMind

Thanks for helping improve YihuiMind!

## Development Setup

Zero-install local mode (embedded PGlite — no Docker required):

```bash
pnpm install
pnpm dev
```

Or with PostgreSQL via Docker Compose:

```bash
cp .env.example .env.local
# uncomment DATABASE_URL=postgresql://yihuimind:yihuimind@127.0.0.1:5432/yihuimind in .env.local
pnpm db:up
pnpm install
pnpm db:setup
pnpm dev
```

## Before Submitting a Pull Request

1. Keep engine code generic — never hardcode personal domains, local machine paths, or private credentials. Put customizable behavior in `yihuimind.config.ts` or environment variables.
2. Preserve optimistic locking (`expectedVersion`), idempotency (`idempotencyKey`), and audit logging on all platform state mutations.
3. Verify all checks pass:

```bash
pnpm check            # fumadocs-mdx + typecheck + Biome format + privacy scan + local PGlite & security tests
pnpm test:platform    # full platform suite (PostgreSQL + PGlite)
pnpm build
```
