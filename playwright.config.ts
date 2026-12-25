import { randomBytes } from "node:crypto";

import { defineConfig } from "@playwright/test";
import { z } from "zod";

const PORT = z.coerce.number().int().default(8799).parse(process.env["THREADSIFT_SMOKE_PORT"]);

const RESTORE_PORT = PORT + 1;

const urlOf = (port: number): string => `http://127.0.0.1:${port}`;

const TARGET = z.enum(["worker", "container", "node"]).parse(process.env["THREADSIFT_TARGET"]);

const MIGRATED_D1 = process.env["THREADSIFT_MIGRATED_D1"];

process.env["SETUP_CODE"] ??= randomBytes(24).toString("base64url");

process.env["THREADSIFT_SECRET_KEY"] ??= randomBytes(32).toString("hex");

function workerCommand(port: number, state: string): string {
  return [
    `rm -rf ${state}`,
    "umask 077",
    `mkdir -p ${state}`,
    ...(MIGRATED_D1 === undefined ? [] : [`cp -r "$THREADSIFT_MIGRATED_D1" ${state}/state`]),
    `printf 'SETUP_CODE=%s\\nTHREADSIFT_SECRET_KEY=%s\\n' "$SETUP_CODE" "$THREADSIFT_SECRET_KEY" > ${state}/env`,
    `exec bash tools/worker-local.sh ${state}/state ${port} --ip 127.0.0.1 --inspector-port 0 --env-file ${state}/env`,
  ].join(" && ");
}

function nodeCommand(port: number, state: string): string {
  return [
    `rm -rf ${state}/node`,
    "umask 077",
    `mkdir -p ${state}/node/vault`,
    `exec env NODE_ENV=production HOST=127.0.0.1 PORT=${port} DATA_DIR=${state}/node node src/targets/node/index.ts`,
  ].join(" && ");
}

function containerRun(port: number): string {
  return `podman run --rm --name threadsift-smoke-${port} --publish 127.0.0.1:${port}:8080 --env SETUP_CODE --env THREADSIFT_SECRET_KEY`;
}

const IMAGE = '"${THREADSIFT_IMAGE:?run through devenv tasks}"';

const INSTALL_CLAUDE_CODE =
  "env -u CLAUDE_CODE_OAUTH_TOKEN -u SETUP_CODE -u THREADSIFT_SECRET_KEY npm install --global --min-release-age=3 @anthropic-ai/claude-code";

const LIVE_CONTAINER = `exec ${containerRun(PORT)} --env CLAUDE_CODE_OAUTH_TOKEN ${IMAGE} sh -c '${INSTALL_CLAUDE_CODE} && claude --version && exec node src/targets/node/index.ts'`;

const LIVE = process.env["THREADSIFT_LIVE"] === "1";

function serverOf(port: number, state: string) {
  const servers = {
    worker: { command: workerCommand(port, state), timeout: 180_000 },
    node: { command: nodeCommand(port, state), timeout: 60_000 },
    container: LIVE
      ? { command: LIVE_CONTAINER, timeout: 180_000 }
      : { command: `exec ${containerRun(port)} ${IMAGE}`, timeout: 60_000 },
  };

  return {
    ...servers[TARGET],
    url: `${urlOf(port)}/api/session`,
    reuseExistingServer: false,
    gracefulShutdown: { signal: "SIGTERM" as const, timeout: 15_000 },
    stdout: "pipe" as const,
  };
}

process.env["THREADSIFT_SMOKE_RESTORE_URL"] = urlOf(RESTORE_PORT);

function startedBeside({ url: _url, ...server }: ReturnType<typeof serverOf>) {
  return server;
}

const FIRST_INSTANCE = serverOf(PORT, ".wrangler/smoke");

export default defineConfig({
  testDir: "smoke",
  workers: 2,
  expect: { timeout: 20_000 },
  reporter: "list",
  use: { baseURL: urlOf(PORT), trace: "retain-on-failure" },
  projects: [
    {
      name: "smoke",
      testMatch: "smoke.spec.ts",
      timeout: 180_000,
      fullyParallel: true,
      use: { actionTimeout: 20_000 },
    },
    {
      name: "live",
      testMatch: "live.spec.ts",
      workers: 1,
      timeout: 1_200_000,
      use: { trace: "off" },
    },
  ],
  webServer: LIVE
    ? [FIRST_INSTANCE]
    : [startedBeside(serverOf(RESTORE_PORT, ".wrangler/smoke-restore")), FIRST_INSTANCE],
});
