FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1 YIHUIMIND_STANDALONE=1 NODE_OPTIONS=--max-old-space-size=4096
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN ./node_modules/.bin/fumadocs-mdx && pnpm build && pnpm build:platform-tools

FROM node:22-bookworm-slim AS runtime
WORKDIR /app
# Fail-closed by default: do NOT enable YIHUIMIND_AUTH_MODE=none in the image.
# Local docker-compose maps 127.0.0.1:4400 -> 3000; public deployments MUST configure
# YIHUIMIND_AUTH_MODE=token + YIHUIMIND_SERVICE_TOKENS (or Cloudflare Access).
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 NEXT_TELEMETRY_DISABLED=1 YIHUIMIND_LOCAL_CAPABILITIES=false
RUN groupadd --system --gid 1001 yihuimind && useradd --system --uid 1001 --gid yihuimind yihuimind
COPY --from=build --chown=yihuimind:yihuimind /app/.next/standalone ./
COPY --from=build --chown=yihuimind:yihuimind /app/.next/static ./.next/static
COPY --from=build --chown=yihuimind:yihuimind /app/public ./public
COPY --from=build --chown=yihuimind:yihuimind /app/content ./content
COPY --from=build --chown=yihuimind:yihuimind /app/src/data ./src/data
COPY --from=build --chown=yihuimind:yihuimind /app/db ./db
COPY --from=build --chown=yihuimind:yihuimind /app/scripts/platform/migrate.mjs ./scripts/platform/migrate.mjs
COPY --from=build --chown=yihuimind:yihuimind /app/dist/platform ./dist/platform
RUN mkdir -p /app/media /app/.yihuimind-data && chown -R yihuimind:yihuimind /app/media /app/.yihuimind-data
USER yihuimind
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
