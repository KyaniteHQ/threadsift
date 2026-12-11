import { readdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";

import { unstable_DevEnv as DevEnv } from "wrangler";
import { z } from "zod";

import { errnoCodeOf, withCleanup } from "../src/core/kernel/failure-log.ts";

const CONFIG = "wrangler.jsonc";
const RUN_DEADLINE_MS = 30_000;
const STOP_DEADLINE_MS = 5000;
const STOP_FAILURE = { event: "worker-startup-runtime-stop-failed", fields: {} };
const PROCESS_STAT =
  /^\d+ \((?<command>.*)\) \S (?<parent>\d+)(?: -?\d+){9} (?<user>\d+) (?<system>\d+)/su;

const StatSchema = z.object({
  command: z.string(),
  parent: z.coerce.number().int(),
  user: z.coerce.number().int().nonnegative(),
  system: z.coerce.number().int().nonnegative(),
});

const RuntimeFailureSchema = z.object({ cause: z.instanceof(Error) });

const WARM_PATH = "/api/startup-warm";
export const PROBE_ANSWER = "startup-probe ";

function deadline(milliseconds: number, what: string): AbortSignal {
  const controller = new AbortController();

  setTimeout(() => {
    controller.abort(new Error(`${what} did not finish within ${String(milliseconds)} ms`));
  }, milliseconds).unref();

  return controller.signal;
}

function within<Value>(work: Readonly<Promise<Value>>, signal: AbortSignal): Promise<Value> {
  const { promise, reject } = Promise.withResolvers<never>();
  const onAbort = (): void => {
    reject(signal.reason);
  };

  if (signal.aborted) onAbort();
  else signal.addEventListener("abort", onAbort, { once: true });

  return Promise.race([work, promise]).finally(() => {
    signal.removeEventListener("abort", onAbort);
  });
}

function ownedRuntime(pid: string) {
  try {
    const stat = StatSchema.parse(
      PROCESS_STAT.exec(readFileSync(`/proc/${pid}/stat`, "utf8"))?.groups,
    );

    return stat.parent === process.pid && stat.command === "workerd" ? stat : null;
  } catch (error) {
    if (["ENOENT", "ESRCH"].includes(errnoCodeOf(error))) return null;

    throw error;
  }
}

function runtimePids(): ReadonlyArray<string> {
  return readdirSync("/proc")
    .filter((entry) => /^\d+$/u.test(entry) && ownedRuntime(entry) !== null)
    .toSorted();
}

function cpuTicks(pids: ReadonlyArray<string>): number {
  return pids.reduce((total, pid) => {
    const stat = ownedRuntime(pid);

    if (stat === null) throw new Error(`The runtime process ${pid} is gone`);

    return total + stat.user + stat.system;
  }, 0);
}

export function killRuntimes(): void {
  for (const pid of runtimePids()) {
    try {
      process.kill(Number(pid), "SIGKILL");
    } catch (error) {
      if (errnoCodeOf(error) !== "ESRCH") throw error;
    }
  }
}

function refuseSignIn(): never {
  throw new Error("The startup check is local and must not sign in to Cloudflare");
}

function localWorker(entrypoint: string) {
  return {
    config: CONFIG,
    entrypoint,
    build: { moduleRoot: dirname(entrypoint), custom: { command: "" } },
    dev: {
      remote: false,
      auth: refuseSignIn,
      server: { hostname: "127.0.0.1", port: 0 },
      inspector: false as const,
      logLevel: "none" as const,
      watch: false,
      persist: false as const,
    },
  };
}

type FailureEvent = Readonly<Error> | Readonly<{ cause: Readonly<Error> }>;

type ProbeResponse = Readonly<{
  ok: boolean;
  status: number;
  text: () => Promise<string>;
}>;

function probe(
  fetchFrom: (url: URL, signal: AbortSignal) => Promise<ProbeResponse>,
  origin: URL,
  signal: AbortSignal,
) {
  return async (requested: string): Promise<void> => {
    const url = new URL(requested, origin);
    const response = await within(fetchFrom(url, signal), signal);
    const body = await within(response.text(), signal);

    if (!response.ok || body !== `${PROBE_ANSWER}${url.pathname}`) {
      throw new Error(
        `The startup probe ${requested} answered ${String(response.status)}, not the entry's answer: ${body.slice(0, 200)}`,
      );
    }
  };
}

async function ticksOfRequest(
  send: (path: string) => Promise<void>,
  path: string,
): Promise<number> {
  await send(WARM_PATH);

  const pids = runtimePids();

  if (pids.length === 0) throw new Error("The startup run left no workerd process to measure");

  const before = cpuTicks(pids);

  if (before === 0) throw new Error("The runtime reports no CPU time since it started");

  await send(path);

  const after = cpuTicks(pids);

  if (runtimePids().join() !== pids.join()) {
    throw new Error("The runtime processes changed during the measurement");
  }

  if (after < before) throw new Error("The runtime's CPU counter went backwards");

  return after - before;
}

export function requestCpuTicks(entrypoint: string, path: string): Promise<number> {
  const signal = deadline(RUN_DEADLINE_MS, "A startup run");
  const runtime = new DevEnv();
  const start = async () => {
    const ready = Promise.withResolvers<void>();
    const onReady = (): void => {
      ready.resolve();
    };
    const onFailure = (event: FailureEvent): void => {
      ready.reject(event);
    };

    runtime.once("reloadComplete", onReady);
    runtime.once("buildFailed", onFailure);
    runtime.once("error", onFailure);

    try {
      const [, worker] = await Promise.all([
        ready.promise,
        runtime.startWorker(localWorker(entrypoint)),
      ]);
      const origin = await worker.url;

      return probe((url, aborted) => worker.fetch(url, { signal: aborted }), origin, signal);
    } catch (error) {
      const failure = RuntimeFailureSchema.safeParse(error);

      throw failure.success ? failure.data.cause : error;
    } finally {
      runtime.off("reloadComplete", onReady);
      runtime.off("buildFailed", onFailure);
      runtime.off("error", onFailure);
    }
  };
  const stop = async () => {
    try {
      await within(runtime.teardown(), deadline(STOP_DEADLINE_MS, "Stopping the runtime"));
    } finally {
      killRuntimes();
    }
  };

  return withCleanup(
    STOP_FAILURE,
    async () => ticksOfRequest(await within(start(), signal), path),
    stop,
  );
}
