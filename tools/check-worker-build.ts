import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdtempDisposableSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { constants } from "node:os";
import { join, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";

import { createTestHarness } from "wrangler";
import { z } from "zod";

import { errnoCodeOf, withCleanup } from "../src/core/kernel/failure-log.ts";

const LIMIT_MIB = 64;
const STARTUP_LIMIT_MS = 80;
const STARTUP_RUNS = 5;
const OUTPUT_DIR = "dist/worker";
const BUNDLE = `${OUTPUT_DIR}/worker.bundle`;
const BYTES_PER_UNIT = { B: 1, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3 };
const BYTES_PER_MIB = 1024 ** 2;
const TOTAL_UPLOAD = /Total Upload: (?<amount>\d+(?:\.\d+)?) (?<unit>B|KiB|MiB|GiB)/u;
const CONFIG = "wrangler.jsonc";
const SCRATCH_PREFIX = "dist/startup-";
const IMPORT_PATH = "/import";
const STARTUP_MAIN = "startup-main.mjs";
const RUN_DEADLINE_MS = 30_000;
const STOP_DEADLINE_MS = 5000;
const SIGNALS = ["SIGINT", "SIGTERM"] as const;
const NOT_A_MODULE = /\.map$/u;
const STOP_FAILURE = { event: "worker-startup-runtime-stop-failed", fields: {} };
const PROCESS_STAT =
  /^\d+ \((?<command>.*)\) \S (?<parent>\d+)(?: -?\d+){9} (?<user>\d+) (?<system>\d+)/su;

const UploadSchema = z.object({
  amount: z.coerce.number(),
  unit: z.enum(["B", "KiB", "MiB", "GiB"]),
});

const MetadataSchema = z.object({ main_module: z.string() });

const StatSchema = z.object({
  command: z.string(),
  parent: z.coerce.number().int(),
  user: z.coerce.number().int().nonnegative(),
  system: z.coerce.number().int().nonnegative(),
});

const TicksSchema = z.coerce.number().int().positive();

function wrangler(args: ReadonlyArray<string>) {
  const result = spawnSync("pnpm", ["exec", "wrangler", ...args], {
    encoding: "utf8",
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
  });

  const output = stripVTControlCharacters(`${result.stdout ?? ""}${result.stderr ?? ""}`);
  const failure = result.error?.message ?? `exit ${result.signal ?? result.status}`;

  return {
    output,
    failure: result.status === 0 ? null : `${output}\nwrangler ${args[0]} failed: ${failure}`,
  };
}

function sizeCheck(): string | null {
  const { output, failure } = wrangler([
    "deploy",
    "--dry-run",
    "--outdir",
    OUTPUT_DIR,
    "--outfile",
    BUNDLE,
  ]);

  if (failure !== null) return failure;

  const upload = UploadSchema.safeParse(TOTAL_UPLOAD.exec(output)?.groups);

  if (!upload.success) return `${output}\nwrangler printed no Total Upload line`;

  const mebibytes = (upload.data.amount * BYTES_PER_UNIT[upload.data.unit]) / BYTES_PER_MIB;

  process.stdout.write(
    `Worker bundle: ${mebibytes.toFixed(2)} MiB uncompressed, limit ${LIMIT_MIB} MiB\n`,
  );

  return mebibytes > LIMIT_MIB ? "Worker bundle exceeds its size limit" : null;
}

type Harness = ReturnType<typeof createTestHarness>;

let scratch: string | undefined;

async function mainModule(): Promise<string> {
  const bytes = readFileSync(BUNDLE);
  const boundary = bytes.subarray(2, bytes.indexOf("\n")).toString().trim();
  const parts = await new Response(bytes, {
    headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
  }).formData();

  return MetadataSchema.parse(JSON.parse(z.string().parse(parts.get("metadata")))).main_module;
}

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

function killRuntime(): void {
  for (const pid of runtimePids()) {
    try {
      process.kill(Number(pid), "SIGKILL");
    } catch (error) {
      if (errnoCodeOf(error) !== "ESRCH") throw error;
    }
  }
}

async function stopRuntime(server: Readonly<Harness>): Promise<void> {
  try {
    await within(server.close(), deadline(STOP_DEADLINE_MS, "Stopping the runtime"));
  } finally {
    killRuntime();
  }
}

function importTicks(directory: string): Promise<number> {
  const signal = deadline(RUN_DEADLINE_MS, "A startup run");
  const server = createTestHarness({
    workers: [{ configPath: CONFIG, prebuiltWorkerDir: directory }],
  });
  const request = async (path: string) => {
    const response = await within(server.fetch(path, { signal }), signal);
    const body = await within(response.text(), signal);

    if (!response.ok) {
      throw new Error(`The startup probe answered ${String(response.status)}: ${body}`);
    }
  };

  return withCleanup(
    STOP_FAILURE,
    async () => {
      await within(server.listen(), signal);
      await request("/");

      const pids = runtimePids();

      if (pids.length === 0) throw new Error("The startup run left no workerd process to measure");

      const before = cpuTicks(pids);

      if (before === 0) throw new Error("The runtime reports no CPU time since it started");

      await request(IMPORT_PATH);

      const after = cpuTicks(pids);

      if (runtimePids().join() !== pids.join()) {
        throw new Error("The runtime processes changed during the measurement");
      }

      if (after < before) throw new Error("The runtime's CPU counter went backwards");

      return after - before;
    },
    () => stopRuntime(server),
  );
}

async function startupCheck(): Promise<string | null> {
  const main = await mainModule();
  const tickMs =
    1000 / TicksSchema.parse(spawnSync("getconf", ["CLK_TCK"], { encoding: "utf8" }).stdout.trim());
  using folder = mkdtempDisposableSync(SCRATCH_PREFIX);
  const directory = resolve(folder.path);

  scratch = directory;

  cpSync(OUTPUT_DIR, directory, { recursive: true, filter: (path) => !NOT_A_MODULE.test(path) });
  renameSync(join(directory, main), join(directory, STARTUP_MAIN));
  writeFileSync(
    join(directory, main),
    `export default {
  async fetch(request) {
    if (new URL(request.url).pathname === "${IMPORT_PATH}") await import("./${STARTUP_MAIN}");
    return new Response("ok");
  },
};
`,
  );

  const times: Array<number> = [];

  for (let run = 1; run <= STARTUP_RUNS; run += 1) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Runtimes of one run cannot be told apart from those of another.
    times.push((await importTicks(directory)) * tickMs);
  }

  const median = times.toSorted((first, second) => first - second).at(Math.floor(times.length / 2));

  if (median === undefined) return "Worker startup produced no measurements";

  process.stdout.write(
    `Worker startup: ${times.map((time) => time.toFixed(0)).join(", ")} ms of CPU in steps of ${tickMs.toFixed(0)} ms. Median ${median.toFixed(0)} ms, limit ${STARTUP_LIMIT_MS} ms\n`,
  );

  return median > STARTUP_LIMIT_MS
    ? `Worker startup exceeds its time limit. Profile it with: pnpm exec wrangler check startup --worker ${BUNDLE}`
    : null;
}

process.on("exit", () => {
  killRuntime();

  if (scratch !== undefined) rmSync(scratch, { recursive: true, force: true });
});

for (const name of SIGNALS) {
  process.once(name, () => {
    process.stderr.write(`Interrupted by ${name}\n`);
    process.exit(128 + constants.signals[name]);
  });
}

let failure: string | null;

try {
  failure = sizeCheck() ?? (await startupCheck());
} catch (error) {
  failure = error instanceof Error ? error.message : String(error);
}

if (failure !== null) {
  process.stderr.write(`${failure}\n`);
  process.exitCode = 1;
}
