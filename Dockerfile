# HARU Admin production image (M12, docs/DEPLOYMENT.md). Built on the server from the repo:
#   docker compose -f docker-compose.prod.yml build
# One stage on purpose: the image keeps the Prisma CLI and tsx, so migrations
# (`prisma migrate deploy`), `pnpm admin:create` and `pnpm health` run inside it.
FROM node:22.20.0-bookworm-slim

ENV NEXT_TELEMETRY_DISABLED=1 \
    COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable && mkdir /app && chown node:node /app
USER node
WORKDIR /app

# Dependencies first, so a code change doesn't reinstall them. `postinstall` generates the
# Prisma client, which needs the schema.
COPY --chown=node:node package.json pnpm-lock.yaml pnpm-workspace.yaml prisma.config.ts ./
COPY --chown=node:node prisma ./prisma
RUN pnpm install --frozen-lockfile

COPY --chown=node:node . .
# The build never connects to the database; lib/env.ts only checks the URL's shape.
RUN DATABASE_URL="postgresql://build:build@localhost:5432/build" pnpm build

ENV NODE_ENV=production
EXPOSE 3000
# Listens on all interfaces inside the container; Compose publishes it on 127.0.0.1 only.
CMD ["pnpm", "exec", "next", "start", "-H", "0.0.0.0", "-p", "3000"]
