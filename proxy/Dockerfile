# NightLand WebSocket proxy: one fixed game server, PROXY protocol with the player's IP, per-IP limits.
# Settings come from the environment (see .env.example in the repository root and docs/deployment.md).
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
RUN npm ci --omit=dev
COPY src ./src
USER node
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- "http://127.0.0.1:${LISTEN_PORT:-8080}/healthz" || exit 1
CMD ["node", "src/index.js"]
