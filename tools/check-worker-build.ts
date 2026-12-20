import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdtempDisposableSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { constants } from "node:os";
import { join, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";

import { z } from "zod";

import { killRuntimes, PROBE_ANSWER, requestCpuTicks } from "./worker-request-cpu.ts";

const LIMIT_MIB = 64;
const STARTUP_LIMIT_MS = 80;
const STARTUP_RUNS = 5;
const OUTPUT_DIR = "dist/worker";
const BUNDLE = `${OUTPUT_DIR}/worker.bundle`;
const BYTES_PER_UNIT = { B: 1, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3 };
const BYTES_PER_MIB = 1024 ** 2;
const WARNING_LINE = /^▲ \[WARNING\].*$/gmu;
const TOTAL_UPLOAD = /Total Upload: (?<amount>\d+(?:\.\d+)?) (?<unit>B|KiB|MiB|GiB)/u;
const SCRATCH_PREFIX = "dist/startup-";
const IMPORT_PATH = "/api/startup-import";
const STARTUP_MAIN = "startup-main.mjs";
const SIGNALS = ["SIGINT", "SIGTERM"] as const;
const NOT_A_MODULE = /\.map$/u;

const UploadSchema = z.object({
  amount: z.coerce.number(),
  unit: z.enum(["B", "KiB", "MiB", "GiB"]),
});

const MetadataSchema = z.object({ main_module: z.string() });

const TicksSchema = z.coerce.number().int().positive();

function wrangler(args: ReadonlyArray<string>) {
  const result = spawnSync("pnpm", ["exec", "wrangler", ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      WRANGLER_HIDE_BANNER: "true",
      WRANGLER_SEND_ERROR_REPORTS: "false",
      WRANGLER_SEND_METRICS: "false",
    },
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
    "--env",
    "",
    "--dry-run",
    "--outdir",
    OUTPUT_DIR,
    "--outfile",
    BUNDLE,
  ]);

  if (failure !== null) return failure;

  for (const warning of output.match(WARNING_LINE) ?? []) process.stderr.write(`${warning}\n`);

  const upload = UploadSchema.safeParse(TOTAL_UPLOAD.exec(output)?.groups);

  if (!upload.success) return `${output}\nwrangler printed no Total Upload line`;

  const mebibytes = (upload.data.amount * BYTES_PER_UNIT[upload.data.unit]) / BYTES_PER_MIB;

  process.stdout.write(
    `Worker bundle: ${mebibytes.toFixed(2)} MiB uncompressed, limit ${LIMIT_MIB} MiB\n`,
  );

  return mebibytes > LIMIT_MIB ? "Worker bundle exceeds its size limit" : null;
}

async function mainModule(): Promise<string> {
  const bytes = readFileSync(BUNDLE);
  const boundary = bytes.subarray(2, bytes.indexOf("\n")).toString().trim();
  const parts = await new Response(bytes, {
    headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
  }).formData();

  return MetadataSchema.parse(JSON.parse(z.string().parse(parts.get("metadata")))).main_module;
}

let scratch: string | undefined;

process.env["CLOUDFLARE_CF_FETCH_ENABLED"] = "false";

async function startupCheck(): Promise<string | null> {
  const main = await mainModule();
  const tickMs =
    1000 / TicksSchema.parse(spawnSync("getconf", ["CLK_TCK"], { encoding: "utf8" }).stdout.trim());
  using folder = mkdtempDisposableSync(SCRATCH_PREFIX);
  const directory = resolve(folder.path);

  scratch = directory;

  cpSync(OUTPUT_DIR, directory, { recursive: true, filter: (path) => !NOT_A_MODULE.test(path) });
  renameSync(join(directory, main), join(directory, STARTUP_MAIN));
  const entrypoint = join(directory, main);

  writeFileSync(
    entrypoint,
    `export default {
  async fetch(request) {
    const { pathname } = new URL(request.url);

    if (pathname === "${IMPORT_PATH}") await import("./${STARTUP_MAIN}");

    return new Response("${PROBE_ANSWER}" + pathname);
  },
};
`,
  );

  const times: Array<number> = [];

  for (let run = 1; run <= STARTUP_RUNS; run += 1) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Runtimes of one run cannot be told apart from those of another.
    times.push((await requestCpuTicks(entrypoint, IMPORT_PATH)) * tickMs);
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
  killRuntimes();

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
