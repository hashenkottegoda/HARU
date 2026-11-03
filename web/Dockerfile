# HARU Cookies public site (harucookies.com, ARCH D-59, docs/DEPLOYMENT.md). Built on the server:
#   docker compose -f docker-compose.prod.yml build site
# Stage 1 builds the Next.js static export; stage 2 serves those files with nginx. The image holds
# no Node, no source and no secrets: only HTML, CSS, JS, images and the reel.
FROM node:22.20.0-bookworm-slim AS build
ENV NEXT_TELEMETRY_DISABLED=1 \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && mkdir /web && chown node:node /web
USER node
WORKDIR /web
COPY --chown=node:node package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile --ignore-workspace
COPY --chown=node:node . .
RUN pnpm build

FROM nginx:1.28.0-alpine
COPY --from=build /web/out /usr/share/nginx/html
