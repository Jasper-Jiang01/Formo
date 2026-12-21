# Stage 1: Build static frontend bundle
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY . .
ARG VITE_AUTHING_ISSUER=""
ARG VITE_AUTHING_CLIENT_ID=""
ARG VITE_ENABLE_PURCHASES="0"
ARG VITE_UPGRADE_URL=""
ENV VITE_AUTHING_ISSUER=${VITE_AUTHING_ISSUER} \
    VITE_AUTHING_CLIENT_ID=${VITE_AUTHING_CLIENT_ID}
RUN npm run build

# Stage 2: Production runtime (Node 22 native TypeScript + built dist/)
FROM node:22-alpine AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    ALTERA_API_HOST=0.0.0.0 \
    ALTERA_API_PORT=8787 \
    ALTERA_SERVE_DIST=1 \
    ALTERA_PLATFORM_ENABLED=1 \
    ALTERA_AUTH_REQUIRED=1 \
    ALTERA_INVITE_ONLY=1 \
    ALTERA_DEFAULT_TIER=free \
    ALTERA_USAGE_DB=/data/altera-usage.sqlite

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && mkdir -p /data && chown node:node /data
USER node

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server ./server
COPY --from=builder /app/src/core ./src/core
COPY --from=builder /app/src/features ./src/features

EXPOSE 8787

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8787/healthz || exit 1

CMD ["node", "server/start.ts"]
