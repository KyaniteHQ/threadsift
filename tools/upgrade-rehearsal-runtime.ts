import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { dirname } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { z } from "zod";

import { bestEffort } from "../src/core/kernel/failure-log.ts";
import { freePort } from "./readme-images/loopback.ts";
import { liveStops } from "./x-api-probe-process.ts";

const START_DEADLINE_MS = 30_000;

const STOP_DEADLINE_MS = 15_000;

const REQUEST_DEADLINE_MS = 30_000;

const POLL_MS = 100;

const KEPT_CHARS = 2000;

const SETUP_CODE = "rehearsal-setup-code-for-synthetic-data-0001";

const ItemPageSchema = z.object({
  items: z.array(z.object({ id: z.number(), title: z.string().nullable() })),
  next: z.string().nullable(),
});

const TokenSchema = z.object({ value: z.string() });

const SessionSchema = z.object({ state: z.string(), needsOwnerKey: z.boolean().optional() });

export interface Runtime {
  readonly port: number;
  readonly ended: () => string | null;
  readonly output: () => string;
  readonly stop: (signal: "SIGTERM" | "SIGKILL") => Promise<void>;
}

interface Reply {
  readonly status: number;
  readonly cookie: string | null;
  readonly body: unknown;
}

export interface Credential {
  readonly cookie?: string;
  readonly token?: string;
}

interface Request extends Credential {
  readonly method?: string;
  readonly body?: unknown;
  readonly deadlineMs?: number;
}

export async function call(
  runtime: Readonly<Runtime>,
  path: string,
  options: Readonly<Request> = {},
): Promise<Reply> {
  const headers = new Headers({ "content-type": "application/json" });

  if (options.cookie !== undefined) headers.set("cookie", options.cookie);

  if (options.token !== undefined) headers.set("authorization", `Bearer ${options.token}`);

  const init: RequestInit = {
    method: options.method ?? "GET",
    headers,
    signal: AbortSignal.timeout(options.deadlineMs ?? REQUEST_DEADLINE_MS),
  };

  if (options.body !== undefined) init.body = JSON.stringify(options.body);

  const response = await fetch(`http://127.0.0.1:${String(runtime.port)}${path}`, init);
  const text = await response.text();
  const body: unknown = text === "" ? null : JSON.parse(text);

  return {
    status: response.status,
    cookie: response.headers.getSetCookie()[0]?.split(";")[0] ?? null,
    body,
  };
}

async function waitedUntilReady(runtime: Readonly<Runtime>): Promise<void> {
  const deadline = Date.now() + START_DEADLINE_MS;

  while (Date.now() < deadline) {
    const ended = runtime.ended();

    if (ended !== null) {
      throw new Error(`the runtime ended (${ended}): ${runtime.output().slice(-KEPT_CHARS)}`);
    }

    // oxlint-disable-next-line eslint/no-await-in-loop -- The start is polled until the runtime answers.
    const reply = await call(runtime, "/api/session", {
      deadlineMs: Math.max(1, deadline - Date.now()),
    }).catch(() => null);

    if (reply?.status === 200) return;

    // oxlint-disable-next-line eslint/no-await-in-loop -- The start is polled until the runtime answers.
    await sleep(POLL_MS);
  }

  throw new Error(`the runtime did not answer in time: ${runtime.output().slice(-KEPT_CHARS)}`);
}

class Ending {
  how: string | null = null;

  log = "";
}

interface Watching {
  readonly end: Ending;
  readonly exited: Promise<void>;
}

function watched(child: ChildProcess): Watching {
  const end = new Ending();
  const exited = new Promise<void>((resolve) => {
    child.once("exit", (code, signal) => {
      end.how = signal === null ? `exit ${String(code)}` : `signal ${signal}`;
      resolve();
    });
  });
  const keep = (chunk: string) => {
    end.log = (end.log + chunk).slice(-KEPT_CHARS);
  };

  child.stdout?.setEncoding("utf8").on("data", keep);
  child.stderr?.setEncoding("utf8").on("data", keep);

  return { end, exited };
}

function launched(archive: string, dataDir: string, port: number): Runtime {
  const child = spawn(process.execPath, ["src/targets/node/index.ts"], {
    cwd: archive,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      PATH: dirname(process.execPath),
      HOME: dataDir,
      DATA_DIR: dataDir,
      PORT: String(port),
      HOST: "127.0.0.1",
      SETUP_CODE,
      THREADSIFT_SECRET_KEY: "rehearsal-secret-key-for-synthetic-data-only-0001",
    },
  });
  const { end, exited } = watched(child);
  const stopped = async (signal: "SIGTERM" | "SIGKILL"): Promise<void> => {
    if (end.how !== null) return;

    child.kill(signal);
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
    }, STOP_DEADLINE_MS);
    await exited;
    clearTimeout(timer);
  };
  const killed = () => stopped("SIGKILL");

  liveStops.add(killed);

  return {
    port,
    ended: () => end.how,
    output: () => end.log,
    stop: async (signal) => {
      liveStops.delete(killed);
      await stopped(signal);
    },
  };
}

export async function startRuntime(archive: string, dataDir: string): Promise<Runtime> {
  const runtime = launched(archive, dataDir, await freePort());

  try {
    await waitedUntilReady(runtime);
  } catch (error) {
    await bestEffort({ event: "upgrade-rehearsal-runtime-not-stopped", fields: {} }, () =>
      runtime.stop("SIGKILL"),
    );

    throw error;
  }

  return runtime;
}

export async function failedStart(archive: string, dataDir: string): Promise<string | null> {
  try {
    const runtime = await startRuntime(archive, dataDir);
    await runtime.stop("SIGKILL");

    return null;
  } catch (error) {
    return error instanceof Error ? error.message : "the runtime failed to start";
  }
}

export async function setUpOwner(runtime: Readonly<Runtime>, password: string): Promise<string> {
  const reply = await call(runtime, "/api/setup", {
    method: "POST",
    body: { code: SETUP_CODE, password },
  });

  if (reply.status !== 204 || reply.cookie === null) {
    throw new Error(`setup answered ${String(reply.status)}`);
  }

  return reply.cookie;
}

export async function signIn(runtime: Readonly<Runtime>, password: string): Promise<string> {
  const reply = await call(runtime, "/api/login", { method: "POST", body: { password } });

  if (reply.status !== 204 || reply.cookie === null) {
    throw new Error(`login answered ${String(reply.status)}`);
  }

  return reply.cookie;
}

export async function createToken(runtime: Readonly<Runtime>, cookie: string): Promise<string> {
  const reply = await call(runtime, "/api/tokens", {
    method: "POST",
    cookie,
    body: { name: "rehearsal", scopes: ["read"] },
  });

  return TokenSchema.parse(reply.body).value;
}

export async function itemView(
  runtime: Readonly<Runtime>,
  credential: Readonly<Credential>,
): Promise<string> {
  const hash = createHash("sha256");
  let total = 0;
  let cursor: string | null = null;

  do {
    const query: string = cursor === null ? "" : `?cursor=${encodeURIComponent(cursor)}`;
    // oxlint-disable-next-line eslint/no-await-in-loop -- Each page names the cursor of the next one.
    const reply = await call(runtime, `/api/items${query}`, credential);

    if (reply.status !== 200) throw new Error(`the Item list answered ${String(reply.status)}`);

    const page = ItemPageSchema.parse(reply.body);

    hash.update(JSON.stringify(page.items));
    total += page.items.length;
    cursor = page.next;
  } while (cursor !== null);

  return `${String(total)} Items, ordered ids and titles ${hash.digest("hex")}`;
}

export async function sessionState(runtime: Readonly<Runtime>): Promise<string> {
  const reply = await call(runtime, "/api/session");

  if (reply.status !== 200) throw new Error(`the session answered ${String(reply.status)}`);

  const session = SessionSchema.parse(reply.body);

  return session.needsOwnerKey === true ? `${session.state}, owner key needed` : session.state;
}
