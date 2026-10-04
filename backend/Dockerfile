# Production image for the backend (API, worker and bot share one image; PROCESS_ROLES picks the role).
# Build:  docker build -t job-assistant-backend ./backend
# Run:    docker run --env-file .env -p 4000:4000 job-assistant-backend

FROM node:24-alpine AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN corepack enable && corepack prepare pnpm@10.33.0 --activate

FROM base AS deps
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN pnpm build

FROM base AS prod-deps
WORKDIR /app
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --prod

FROM node:24-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
RUN apk add --no-cache su-exec
# The entrypoint prepares the mounted upload directory, then runs as "node".
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --from=build --chown=node:node /app/src/db/migrations ./dist/db/migrations
COPY --chown=node:node package.json ./
RUN mkdir -p /app/uploads && chown node:node /app/uploads
COPY scripts/docker-entrypoint.sh /usr/local/bin/job-assistant-entrypoint
RUN sed -i 's/\r$//' /usr/local/bin/job-assistant-entrypoint && chmod +x /usr/local/bin/job-assistant-entrypoint
ENTRYPOINT ["/usr/local/bin/job-assistant-entrypoint"]
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD wget -qO- http://127.0.0.1:4000/health/live || exit 1
CMD ["node", "dist/main.js"]
