import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { stripVTControlCharacters } from "node:util";

import { z } from "zod";

const LIMIT_MIB = 64;
const STARTUP_LIMIT_MS = 80;
const STARTUP_RUNS = 5;
const OUTPUT_DIR = "dist/worker";
const BUNDLE = `${OUTPUT_DIR}/worker.bundle`;
const BYTES_PER_UNIT = { B: 1, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3 };
const BYTES_PER_MIB = 1024 ** 2;
const TOTAL_UPLOAD = /Total Upload: (?<amount>\d+(?:\.\d+)?) (?<unit>B|KiB|MiB|GiB)/u;
const ACTIVE_STARTUP = /\bActive: (?<milliseconds>\d+(?:\.\d+)?) ms \(including /u;

const UploadSchema = z.object({
  amount: z.coerce.number(),
  unit: z.enum(["B", "KiB", "MiB", "GiB"]),
});

const ProfileSchema = z.object({
  startTime: z.number(),
  endTime: z.number(),
  nodes: z
    .array(
      z.object({
        id: z.int(),
        callFrame: z.object({
          functionName: z.string(),
          scriptId: z.string(),
          url: z.string(),
          lineNumber: z.int(),
          columnNumber: z.int(),
        }),
      }),
    )
    .nonempty(),
});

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

function profileFailure(path: string): string | null {
  try {
    const profile = ProfileSchema.safeParse(JSON.parse(readFileSync(path, "utf8")));

    return profile.success ? null : `Invalid CPU profile: ${path}`;
  } catch (error) {
    return `Cannot read CPU profile ${path}: ${error instanceof Error ? error.message : String(error)}`;
  }
}

function startupCheck(): string | null {
  const directory = mkdtempSync(`${OUTPUT_DIR}/startup-`);
  const times: Array<number> = [];

  for (let run = 1; run <= STARTUP_RUNS; run += 1) {
    const profile = `${directory}/${run}.cpuprofile`;
    const { output, failure } = wrangler([
      "check",
      "startup",
      "--worker",
      BUNDLE,
      "--outfile",
      profile,
    ]);

    if (failure !== null) return failure;

    const milliseconds = ACTIVE_STARTUP.exec(output)?.groups?.["milliseconds"];

    if (milliseconds === undefined) return `${output}\nwrangler printed no Active startup time`;

    const invalid = profileFailure(profile);

    if (invalid !== null) return invalid;

    times.push(Number(milliseconds));
  }

  const median = times.toSorted((first, second) => first - second).at(Math.floor(times.length / 2));

  if (median === undefined) return "Worker startup produced no measurements";

  process.stdout.write(
    `Worker startup: ${times.join(", ")} ms active. Median ${median} ms, limit ${STARTUP_LIMIT_MS} ms\n`,
  );

  return median > STARTUP_LIMIT_MS ? "Worker startup exceeds its time limit" : null;
}

const failure = sizeCheck() ?? startupCheck();

if (failure !== null) {
  process.stderr.write(`${failure}\n`);
  process.exitCode = 1;
}
