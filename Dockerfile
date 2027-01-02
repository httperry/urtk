# syntax=docker/dockerfile:1

FROM --platform=$BUILDPLATFORM node:22-bookworm-slim AS pnpm-base
ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"
RUN npm install -g pnpm@11.5.0

FROM pnpm-base AS build
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/standalone/package.json apps/standalone/
COPY packages/sandbox/package.json packages/sandbox/
COPY packages/types/package.json packages/types/
COPY packages/viewers/package.json packages/viewers/
COPY packages/workspace/package.json packages/workspace/
RUN pnpm install --frozen-lockfile
COPY packages packages
COPY apps/standalone apps/standalone
ENV URTK_ADAPTER=node
RUN pnpm --filter @urtk/standalone build

FROM pnpm-base AS prod-deps
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/standalone/package.json apps/standalone/
COPY packages/sandbox/package.json packages/sandbox/
COPY packages/types/package.json packages/types/
COPY packages/viewers/package.json packages/viewers/
COPY packages/workspace/package.json packages/workspace/
RUN pnpm install --frozen-lockfile --prod --ignore-scripts

FROM node:22-bookworm-slim AS runtime
RUN apt-get update -qq && \
    apt-get install --no-install-recommends -y git ca-certificates && \
    rm -rf /var/lib/apt/lists/* /var/cache/apt/archives/*

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    URTK_GIT_CACHE_DIR=/app/data/git-cache \
    URTK_CONFIG_STATE_PATH=/app/data/ysws-config.json \
    URTK_PRIORITY_STATE_PATH=/app/data/queue-priority.json \
    URTK_ONBOARDING_STATE_PATH=/app/data/onboarding-state.json \
    URTK_BULLETIN_STATE_PATH=/app/data/bulletin.json \
    URTK_RUBRIC_STATE_PATH=/app/data/rubric.json

WORKDIR /app
RUN mkdir -p /app/data/git-cache /app/modules /home/node/.config/urtk/secrets && \
    chmod 700 /home/node/.config/urtk/secrets && \
    chown -R node:node /app /home/node/.config

COPY --from=prod-deps --chown=node:node /app/package.json /app/pnpm-workspace.yaml ./
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --from=prod-deps --chown=node:node /app/apps/standalone/package.json ./apps/standalone/package.json
COPY --from=prod-deps --chown=node:node /app/apps/standalone/node_modules ./apps/standalone/node_modules
COPY --from=build --chown=node:node /app/apps/standalone/build ./apps/standalone/build

USER node
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "apps/standalone/build"]
