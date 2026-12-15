# syntax=docker/dockerfile:1
# NightLand browser client: the static build served by nginx, with /ws and /rp forwarded to the WebSocket proxy
# (proxy/Dockerfile). See docs/deployment.md and docker-compose.yml.

# ---- build: pnpm build (with the asset audit, which fails the build on any game asset) ----
FROM node:22-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends git ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY patches ./patches
RUN pnpm install --frozen-lockfile
COPY . .
# the client version shown on the connection status screen; .git is not in the build context, so pass it:
#   RELEASE_TAG=$(git rev-parse --short HEAD) docker compose build
ARG RELEASE_TAG=
RUN if [ -n "$RELEASE_TAG" ]; then printf '{"latestTag":"%s","isCommit":true}\n' "$RELEASE_TAG" > assets/release.json; fi
RUN pnpm build

# ---- runtime: nginx; config.json and the site are written from the environment on every start ----
FROM nginx:1.27-alpine
# node runs scripts/nightland/writeConfig.mjs on start (the same validation as the build)
RUN apk add --no-cache nodejs && rm /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html
COPY --from=build /app/dist/config.json /opt/nightland/config.base.json
COPY scripts/nightland/writeConfig.mjs /opt/nightland/writeConfig.mjs
COPY deploy/nginx/ /etc/nginx/nightland/
RUN mv /etc/nginx/nightland/entrypoint.sh /docker-entrypoint.d/40-nightland.sh && chmod +x /docker-entrypoint.d/40-nightland.sh
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- "http://127.0.0.1:${HTTP_PORT:-80}/healthz" || exit 1
