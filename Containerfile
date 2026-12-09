FROM docker.io/library/node:26-slim@sha256:d1bc497dd8ceb2b022365a924f667bca16d1cfe64079911ede70f426a8346818 AS node

FROM node AS base
WORKDIR /app
COPY --parents package.json pnpm-lock.yaml pnpm-workspace.yaml extension/package.json ./
RUN spec="$(node -e 'const field = require("./package.json").packageManager; const pinned = typeof field === "string" ? /^pnpm@(\d+\.\d+\.\d+)\+sha512\.([0-9a-f]{128})$/.exec(field) : null; if (pinned === null) throw new Error("packageManager is not pnpm@<version>+sha512.<128 hex>"); console.log(pinned[1], pinned[2]);')" \
    && version="${spec% *}" && hash="${spec#* }" \
    && npm pack "pnpm@$version" --loglevel=error --pack-destination /tmp \
    && echo "$hash  /tmp/pnpm-$version.tgz" | sha512sum --check --strict \
    && npm install --global "/tmp/pnpm-$version.tgz" \
    && rm "/tmp/pnpm-$version.tgz"

FROM base AS web-build
RUN --mount=type=tmpfs,target=/root --mount=type=tmpfs,target=/tmp \
    pnpm install --frozen-lockfile --filter threadsift --store-dir /pnpm-store \
    && rm -r /pnpm-store
COPY --parents tsconfig.json vite.config.ts design/system/*.css design/system/*.ts tools/theme-script.ts tools/worker-headers.ts src/core/contract src/http/web-headers.ts web ./
RUN pnpm exec vite build

FROM node
LABEL org.opencontainers.image.source=https://github.com/KyaniteHQ/threadsift
ENV NODE_ENV=production DATA_DIR=/data PORT=8080 NPM_CONFIG_PREFIX=/data/cli CLAUDE_CONFIG_DIR=/data/claude CODEX_HOME=/data/codex GROK_HOME=/data/grok THREADSIFT_GROK_AUTO_UPDATE=true
ENV PATH=/data/cli/bin:/data/grok/bin:$PATH
RUN apt-get update && apt-get install --yes --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN mkdir -p /data/cli /data/claude /data/codex /data/grok && chmod 700 /data/codex /data/grok && chown -R node:node /data && ln -s /data /app/.data
VOLUME /data
EXPOSE 8080
CMD ["node", "src/targets/node/index.ts"]
RUN --mount=type=bind,from=base,source=/app,target=/mnt/manifests \
    --mount=type=bind,from=base,source=/usr/local/lib/node_modules/pnpm,target=/mnt/pnpm \
    --mount=type=tmpfs,target=/root --mount=type=tmpfs,target=/tmp \
    cp -r /mnt/manifests/. . \
    && /mnt/pnpm/pnpm install --frozen-lockfile --prod --filter threadsift --store-dir /pnpm-store \
    && rm -r /pnpm-store pnpm-lock.yaml pnpm-workspace.yaml extension
COPY --parents src migrations ./
COPY --from=web-build /app/dist/web dist/web
USER node
LABEL org.opencontainers.image.version=0.9.0
