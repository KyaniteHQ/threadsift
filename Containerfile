FROM docker.io/library/node:26-slim@sha256:a74d637856659a6f5bb7e8e815a0c9c0be1901711ae0d0279c1e8a53e8d0c27e AS node

FROM node AS base
WORKDIR /app
COPY --parents package.json pnpm-lock.yaml pnpm-workspace.yaml patches extension/package.json ./
RUN spec="$(node -e 'const field = require("./package.json").packageManager; const pinned = typeof field === "string" ? /^pnpm@(\d+\.\d+\.\d+)\+sha512\.([0-9a-f]{128})$/.exec(field) : null; if (pinned === null) throw new Error("packageManager is not pnpm@<version>+sha512.<128 hex>"); console.log(pinned[1], pinned[2]);')" \
    && version="${spec% *}" && hash="${spec#* }" \
    && npm pack "pnpm@$version" --loglevel=error --no-update-notifier --pack-destination /tmp \
    && echo "$hash  /tmp/pnpm-$version.tgz" | sha512sum --check --strict \
    && npm install --global --allow-scripts="/tmp/pnpm-$version.tgz" --no-update-notifier "/tmp/pnpm-$version.tgz" \
    && rm "/tmp/pnpm-$version.tgz"

FROM base AS web-build
RUN --mount=type=tmpfs,target=/root --mount=type=tmpfs,target=/tmp \
    pnpm install --frozen-lockfile --filter threadsift --store-dir /pnpm-store \
    && rm -r /pnpm-store
COPY --parents tsconfig.json vite.web.config.ts design/system/*.css design/system/*.ts design/system/faces design/system/fonts design/system/styles tools/diagram-page.ts tools/theme-script.ts tools/worker-headers.ts src/core/contract src/http/web-headers.ts index.html web ./
RUN pnpm exec vite build --config vite.web.config.ts

FROM node
LABEL org.opencontainers.image.source=https://github.com/KyaniteHQ/threadsift
ENV NODE_ENV=production NODE_COMPILE_CACHE=/app/compile-cache DATA_DIR=/data PORT=8080 NPM_CONFIG_PREFIX=/data/cli CLAUDE_CONFIG_DIR=/data/claude CODEX_HOME=/data/codex
ENV PATH=/data/cli/bin:$PATH
RUN apt-get update && apt-get install --yes --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
RUN mkdir -p /data/cli /data/claude /data/codex compile-cache && chmod 700 /data/codex && chown -R node:node /data compile-cache && ln -s /data /app/.data
VOLUME /data
EXPOSE 8080
CMD ["node", "src/targets/node/index.ts"]
RUN --mount=type=bind,from=base,source=/app,target=/mnt/manifests \
    --mount=type=bind,from=base,source=/usr/local/lib/node_modules/pnpm,target=/mnt/pnpm \
    --mount=type=tmpfs,target=/root --mount=type=tmpfs,target=/tmp \
    cp -r /mnt/manifests/. . \
    && /mnt/pnpm/pnpm install --frozen-lockfile --prod --filter threadsift --store-dir /pnpm-store \
    && rm -r /pnpm-store pnpm-lock.yaml pnpm-workspace.yaml patches extension
COPY --parents src migrations ./
COPY --from=web-build /app/dist/web dist/web
USER node
RUN node -e 'Promise.all(["targets/node/ports", "targets/node/http-server", "targets/node/web-routes", "http/app"].map((name) => import(`/app/src/${name}.ts`))).then(() => process.exit())'
LABEL org.opencontainers.image.version=0.9.2
