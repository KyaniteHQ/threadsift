import { randomBytes } from "node:crypto";

import { defineConfig } from "@playwright/test";
import { z } from "zod";

const PORT = z.coerce.number().int().default(8799).parse(process.env["THREADSIFT_SMOKE_PORT"]);

const BASE_URL = `http://127.0.0.1:${PORT}`;

const TARGET = z.enum(["worker", "container", "node"]).parse(process.env["THREADSIFT_TARGET"]);

process.env["SETUP_CODE"] ??= randomBytes(24).toString("base64url");

process.env["THREADSIFT_SECRET_KEY"] ??= randomBytes(32).toString("hex");

const STATE = ".wrangler/smoke";

const WORKER = [
  `rm -rf ${STATE}`,
  "umask 077",
  `mkdir -p ${STATE}`,
  `printf 'SETUP_CODE=%s\\nTHREADSIFT_SECRET_KEY=%s\\n' "$SETUP_CODE" "$THREADSIFT_SECRET_KEY" > ${STATE}/env`,
  `exec bash tools/worker-local.sh ${STATE}/state ${PORT} --ip 127.0.0.1 --inspector-port 0 --env-file ${STATE}/env`,
].join(" && ");

const NODE = [
  `rm -rf ${STATE}/node`,
  "umask 077",
  `mkdir -p ${STATE}/node/vault`,
  `exec env NODE_ENV=production HOST=127.0.0.1 PORT=${PORT} DATA_DIR=${STATE}/node node src/targets/node/index.ts`,
].join(" && ");

const CONTAINER_RUN = `podman run --rm --name threadsift-smoke-${PORT} --publish 127.0.0.1:${PORT}:8080 --env SETUP_CODE --env THREADSIFT_SECRET_KEY`;

const IMAGE = '"${THREADSIFT_IMAGE:?run through devenv tasks}"';

const INSTALL_CLAUDE_CODE =
  "env -u CLAUDE_CODE_OAUTH_TOKEN -u SETUP_CODE -u THREADSIFT_SECRET_KEY npm install --global --min-release-age=3 @anthropic-ai/claude-code";

const LIVE_CONTAINER = `exec ${CONTAINER_RUN} --env CLAUDE_CODE_OAUTH_TOKEN ${IMAGE} sh -c '${INSTALL_CLAUDE_CODE} && claude --version && exec node src/targets/node/index.ts'`;

const LIVE = process.env["THREADSIFT_LIVE"] === "1";

const SERVERS = {
  worker: { command: WORKER, timeout: 180_000 },
  node: { command: NODE, timeout: 60_000 },
  container: LIVE
    ? { command: LIVE_CONTAINER, timeout: 180_000 }
    : { command: `exec ${CONTAINER_RUN} ${IMAGE}`, timeout: 60_000 },
};

export default defineConfig({
  testDir: "smoke",
  globalSetup: "./smoke/owner-key-folder.ts",
  workers: 1,
  expect: { timeout: 20_000 },
  reporter: "list",
  use: { baseURL: BASE_URL, trace: "retain-on-failure" },
  projects: [
    { name: "smoke", testMatch: "smoke.spec.ts", timeout: 360_000 },
    {
      name: "live",
      testMatch: "live.spec.ts",
      timeout: 1_200_000,
      use: { trace: "off" },
    },
  ],
  webServer: {
    ...SERVERS[TARGET],
    url: `${BASE_URL}/api/session`,
    reuseExistingServer: false,
    gracefulShutdown: { signal: "SIGTERM", timeout: 15_000 },
    stdout: "pipe",
  },
});
