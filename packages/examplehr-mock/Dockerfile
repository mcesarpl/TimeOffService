# Build context is the monorepo root (see ../../docker-compose.yml) because
# pnpm workspaces need the root lockfile/workspace manifest to resolve
# dependencies correctly.
FROM node:22-alpine AS builder
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@11.1.2 --activate

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY packages/time-off-service/package.json packages/time-off-service/package.json
COPY packages/hcm-mock/package.json packages/hcm-mock/package.json
COPY packages/examplehr-mock/package.json packages/examplehr-mock/package.json

RUN pnpm install --frozen-lockfile

COPY packages/examplehr-mock packages/examplehr-mock

RUN pnpm --filter examplehr-mock build

FROM node:22-alpine AS runner
WORKDIR /app

COPY --from=builder /app/node_modules /app/node_modules
COPY --from=builder /app/packages/examplehr-mock /app/packages/examplehr-mock

WORKDIR /app/packages/examplehr-mock
EXPOSE 3002
CMD ["node", "dist/main.js"]
