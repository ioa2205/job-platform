FROM node:24-alpine AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.33.0 --activate
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
ARG VITE_APP_NAME=ISH
ARG VITE_SUPPORT_TELEGRAM
ENV VITE_API_URL=""
RUN pnpm build

FROM nginx:stable-alpine AS runtime
# PROXY_SHARED_SECRET defaults to empty so the template always renders; set it in Railway (same value as the backend).
ENV PORT=8080 API_UPSTREAM=http://backend.railway.internal:4000 NGINX_ENTRYPOINT_LOCAL_RESOLVERS=1 PROXY_SHARED_SECRET=""
COPY nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html
COPY nginx/default.conf.template /etc/nginx/templates/default.conf.template
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s CMD wget -qO- http://127.0.0.1:8080/health || exit 1
