import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";

import { z } from "zod";

import { DATABASE_HEADER } from "../../src/core/contract/access-contract.ts";
import { OwnerKeyResponseSchema } from "../../src/core/contract/access-wire.ts";
import { answerJson } from "../answer-json.ts";
import { writeFakeClaude } from "./fake-claude.ts";
import type { Resources } from "./resources.ts";

const SESSION_WAIT_MS = 30_000;

const REQUEST_MS = 30_000;

const STOP_GRACE_MS = 3000;

const SESSION_POLL_MS = 250;

const STDERR_TAIL = 1500;

const ANSWER_SHOWN = 300;

const DATA_FOLDER = "data";

const LISTENING = /"event":"http-listening".*"port":(?<port>\d+)[,}]/u;

const SessionSchema = z.object({ state: z.string() });

const LibrarySchema = z.object({ database: z.string().min(1) });

const AnswerSchema = z.json();

type Json =
  | string
  | number
  | boolean
  | null
  | ReadonlyArray<Json>
  | { readonly [key: string]: Json | undefined };

export interface Instance {
  readonly base: string;
  readonly send: (method: string, path: string, body?: Json, signal?: AbortSignal) => Promise<Json>;
  readonly cookie: string;
  readonly ownerKey: string;
  readonly databaseFile: string;
}

interface Server {
  readonly port: () => string | null;
  readonly exited: () => string | null;
  readonly stop: () => Promise<void>;
}

async function answers(base: string, deadline: number): Promise<boolean> {
  try {
    const response = await fetch(`${base}/api/session`, {
      signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())),
    });

    if (!response.ok) return false;

    await answerJson("The starting Instance", response, SessionSchema);

    return true;
  } catch (error) {
    if (!(error instanceof TypeError || error instanceof DOMException)) throw error;

    return false;
  }
}

async function answeringBase(server: Server, deadline: number): Promise<string> {
  const gone = server.exited();

  if (gone !== null) throw new Error(`The Instance exited before it answered. ${gone}`);

  const port = server.port();
  const base = `http://127.0.0.1:${port ?? ""}`;

  if (port !== null && (await answers(base, deadline))) return base;
  if (Date.now() > deadline) throw new Error("The Instance did not answer /api/session in time.");
  await delay(SESSION_POLL_MS);

  return answeringBase(server, deadline);
}

function withoutSetupCode(text: string): string {
  return text
    .split("\n")
    .filter((line) => !line.includes("Setup code"))
    .join("\n");
}

function serverEnv(where: {
  readonly programs: string;
  readonly home: string;
  readonly dataDir: string;
  readonly code: string;
}) {
  return {
    PATH: where.programs,
    HOME: where.home,
    HOST: "127.0.0.1",
    PORT: "0",
    DATA_DIR: where.dataDir,
    SETUP_CODE: where.code,
    THREADSIFT_SECRET_KEY: randomBytes(32).toString("hex"),
  };
}

function spawnServer(
  root: string,
  scratch: string,
  code: string,
  fakeAiAddress: string | undefined,
): Server {
  const dataDir = join(scratch, DATA_FOLDER);
  const home = join(scratch, "home");
  const programs = join(scratch, "programs");

  if (fakeAiAddress !== undefined) writeFakeClaude(programs, fakeAiAddress);
  mkdirSync(dataDir);
  mkdirSync(home);

  const child = spawn(process.execPath, ["src/targets/node/index.ts"], {
    cwd: root,
    stdio: ["ignore", "ignore", "pipe"],
    env: serverEnv({ programs, home, dataDir, code }),
  });

  let stderr = "";
  let port: string | null = null;
  let failure: string | null = null;

  const done = new Promise<void>((resolve) => {
    child.once("error", ({ message }) => {
      failure = message;
      resolve();
    });
    child.once("close", () => {
      resolve();
    });
  });

  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk: string) => {
    stderr = (stderr + chunk).slice(-STDERR_TAIL);
    port ??= LISTENING.exec(stderr)?.groups?.["port"] ?? null;
  });

  return {
    port: () => port,
    exited: () =>
      failure ??
      (child.exitCode === null && child.signalCode === null
        ? null
        : `Exit ${String(child.exitCode ?? child.signalCode)}. ${withoutSetupCode(stderr)}`),
    stop: async () => {
      if (failure !== null || child.exitCode !== null || child.signalCode !== null) return;

      child.kill("SIGTERM");

      const forced = setTimeout(() => {
        child.kill("SIGKILL");
      }, STOP_GRACE_MS);

      try {
        await done;
      } finally {
        clearTimeout(forced);
      }
    },
  };
}

async function signIn(base: string, code: string): Promise<Pick<Instance, "cookie" | "ownerKey">> {
  const setup = await fetch(`${base}/api/setup`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify({ code }),
    signal: AbortSignal.timeout(REQUEST_MS),
  });

  if (setup.status !== 200) throw new Error(`Setup answered ${String(setup.status)}.`);

  const { ownerKey } = await answerJson("POST /api/setup", setup, OwnerKeyResponseSchema);
  const activated = await fetch(`${base}/api/owner-key/activate`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: base },
    body: JSON.stringify({ key: ownerKey }),
    signal: AbortSignal.timeout(REQUEST_MS),
  });
  const [first] = activated.headers.getSetCookie();

  if (activated.status !== 204 || first === undefined) {
    throw new Error(`Activation answered ${String(activated.status)} without a usable session.`);
  }

  return { cookie: first.split(";")[0] ?? "", ownerKey };
}

async function call(
  base: string,
  session: Readonly<Record<string, string>>,
  method: string,
  path: string,
  body?: Json,
  signal?: AbortSignal,
): Promise<Json> {
  const timeout = AbortSignal.timeout(REQUEST_MS);
  const init: RequestInit = {
    method,
    headers: { ...session, "content-type": "application/json", origin: base },
    signal: signal === undefined ? timeout : AbortSignal.any([timeout, signal]),
  };

  if (body !== undefined) init.body = JSON.stringify(body);
  const response = await fetch(`${base}${path}`, init);

  if (!response.ok) {
    const answer = (await response.text()).slice(0, ANSWER_SHOWN);

    throw new Error(`${method} ${path} answered ${String(response.status)}: ${answer}`);
  }

  return response.status === 204 ? null : answerJson(`${method} ${path}`, response, AnswerSchema);
}

export async function startInstance(
  root: string,
  scratch: string,
  held: Resources,
  fakeAiAddress?: string,
): Promise<Instance> {
  const code = randomBytes(16).toString("hex");
  const server = held.own(spawnServer(root, scratch, code, fakeAiAddress), "Instance", (running) =>
    running.stop(),
  );
  const base = await answeringBase(server, Date.now() + SESSION_WAIT_MS);
  const { cookie, ownerKey } = await signIn(base, code);
  const { database } = LibrarySchema.parse(await call(base, { cookie }, "GET", "/api/session"));
  const session = { cookie, [DATABASE_HEADER]: database };

  return {
    base,
    cookie,
    ownerKey,
    databaseFile: join(scratch, DATA_FOLDER, "threadsift.db"),
    send: (method, path, body, signal) => call(base, session, method, path, body, signal),
  };
}
