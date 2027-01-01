import { spawnSync } from "node:child_process";
import { stripVTControlCharacters } from "node:util";

const LIMIT_MIB = 64;
const BUILD_MS = 5 * 60_000;
const UNITS_PER_MIB = { B: 1024 ** 2, KiB: 1024, MiB: 1, GiB: 1 / 1024 };
const TOTAL_UPLOAD = /Total Upload: (?<amount>\d+(?:\.\d+)?) (?<unit>B|KiB|MiB|GiB)/u;

function mebibytesOf(output: string): number | null {
  const { amount, unit } = TOTAL_UPLOAD.exec(output)?.groups ?? {};
  const known = Object.entries(UNITS_PER_MIB).find(([name]) => name === unit);

  return known === undefined ? null : Number(amount) / known[1];
}

const run = spawnSync("pnpm", ["exec", "cf", "deploy", "--dry-run"], {
  encoding: "utf8",
  timeout: BUILD_MS,
  env: {
    ...process.env,
    CLOUDFLARE_CF_FETCH_ENABLED: "false",
    WRANGLER_HIDE_BANNER: "true",
    CF_SEND_TELEMETRY: "false",
    WRANGLER_SEND_ERROR_REPORTS: "false",
    WRANGLER_SEND_METRICS: "false",
  },
});
const output = stripVTControlCharacters(`${run.stdout ?? ""}${run.stderr ?? ""}`);
const mebibytes = mebibytesOf(output);

process.stdout.write(output);

if (run.status !== 0 || mebibytes === null) {
  process.stderr.write(
    `cf deploy --dry-run built no bundle with a Total Upload line${run.error === undefined ? "" : `: ${run.error.message}`}\n`,
  );
  process.exitCode = 1;
} else {
  process.stdout.write(
    `Worker bundle: ${mebibytes.toFixed(2)} MiB uncompressed, limit ${LIMIT_MIB} MiB\n`,
  );

  if (mebibytes > LIMIT_MIB) {
    process.stderr.write("Worker bundle exceeds its size limit\n");
    process.exitCode = 1;
  }
}
