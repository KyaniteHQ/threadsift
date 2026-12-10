import { spawnSync } from "node:child_process";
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

function wrangler(args: readonly string[]): string {
  const result = spawnSync("pnpm", ["exec", "wrangler", ...args], {
    encoding: "utf8",
    env: { ...process.env, WRANGLER_SEND_METRICS: "false" },
  });

  const output = `${result.stdout}${result.stderr}`;

  if (result.status !== 0) {
    process.stderr.write(output);
    process.exit(result.status ?? 1);
  }

  return stripVTControlCharacters(output);
}

const output = wrangler(["deploy", "--dry-run", "--outdir", OUTPUT_DIR, "--outfile", BUNDLE]);
const upload = UploadSchema.safeParse(TOTAL_UPLOAD.exec(output)?.groups);

if (!upload.success) {
  process.stderr.write(`${output}\nwrangler printed no Total Upload line\n`);
  process.exit(1);
}

const mebibytes = (upload.data.amount * BYTES_PER_UNIT[upload.data.unit]) / BYTES_PER_MIB;

process.stdout.write(
  `Worker bundle: ${mebibytes.toFixed(2)} MiB uncompressed, limit ${LIMIT_MIB} MiB\n`,
);

if (mebibytes > LIMIT_MIB) {
  process.exit(1);
}

const times = Array.from({ length: STARTUP_RUNS }, (_, index) => {
  const profile = `${OUTPUT_DIR}/startup-${index + 1}.cpuprofile`;
  const result = wrangler(["check", "startup", "--worker", BUNDLE, "--outfile", profile]);
  const milliseconds = ACTIVE_STARTUP.exec(result)?.groups?.["milliseconds"];

  if (milliseconds === undefined) {
    process.stderr.write(`${result}\nwrangler printed no Active startup time\n`);
    process.exit(1);
  }

  return Number(milliseconds);
});
const median = times.toSorted((first, second) => first - second).at(Math.floor(times.length / 2));

process.stdout.write(
  `Worker startup: ${times.join(", ")} ms active. Median ${median} ms, limit ${STARTUP_LIMIT_MS} ms\n`,
);

if (median === undefined || median > STARTUP_LIMIT_MS) {
  process.exit(1);
}
