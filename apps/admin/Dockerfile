# HARU Admin production image (docs/DEPLOYMENT.md). Built on the server from the repo root:
#   docker compose -f docker-compose.prod.yml build app
# The build context is the repo root, because the admin needs the shared packages (packages/).
# One stage on purpose: the image keeps the Prisma CLI and tsx, so migrations
# (`prisma migrate deploy`), `pnpm admin:create` and `pnpm health` run inside it.
FROM node:22.20.0-bookworm-slim

ENV NEXT_TELEMETRY_DISABLED=1 \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && mkdir /app && chown node:node /app
USER node
WORKDIR /app

# Dependencies first, so a code change doesn't reinstall them. Only the admin and the packages it
# uses are installed. @haru/db's `postinstall` generates the Prisma client, which needs the schema.
COPY --chown=node:node package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY --chown=node:node apps/admin/package.json apps/admin/
COPY --chown=node:node packages/domain/package.json packages/domain/
COPY --chown=node:node packages/db/package.json packages/db/prisma.config.ts packages/db/
COPY --chown=node:node packages/db/prisma packages/db/prisma
RUN pnpm install --frozen-lockfile --filter "@haru/admin..."

COPY --chown=node:node tsconfig.base.json ./
COPY --chown=node:node packages packages
COPY --chown=node:node apps/admin apps/admin
# The build never connects to the database; lib/env.ts only checks the URL's shape.
RUN DATABASE_URL="postgresql://build:build@localhost:5432/build" pnpm --filter @haru/admin build

ENV NODE_ENV=production
WORKDIR /app/apps/admin
EXPOSE 3000
# Listens on all interfaces inside the container; Compose publishes it on 127.0.0.1 only.
CMD ["pnpm", "exec", "next", "start", "-H", "0.0.0.0", "-p", "3000"]
