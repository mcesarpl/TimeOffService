# Build context is the monorepo root (see ../../docker-compose.yml) because
# pnpm workspaces need the root lockfile/workspace manifest to resolve
# dependencies correctly.
FROM node:22-alpine AS builder
WORKDIR /app
RUN apk add --no-cache openssl
RUN corepack enable && corepack prepare pnpm@11.1.2 --activate

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/time-off-service/package.json packages/time-off-service/package.json
COPY packages/hcm-mock/package.json packages/hcm-mock/package.json
COPY packages/examplehr-mock/package.json packages/examplehr-mock/package.json

RUN pnpm install --frozen-lockfile

COPY packages/time-off-service packages/time-off-service

RUN pnpm --filter time-off-service exec prisma generate
RUN pnpm --filter time-off-service build

FROM node:22-alpine AS runner
WORKDIR /app
RUN apk add --no-cache openssl

COPY --from=builder /app/node_modules /app/node_modules
COPY --from=builder /app/packages/time-off-service /app/packages/time-off-service

WORKDIR /app/packages/time-off-service
EXPOSE 3000
# The SQLite file lives in a Docker volume (see docker-compose.yml) and may
# not exist yet on first boot, so the schema is pushed on every startup —
# harmless and idempotent when the volume already has data.
CMD ["sh", "-c", "node_modules/.bin/prisma db push --skip-generate && node dist/infra/main.js"]
