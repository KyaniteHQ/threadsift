import { spawnSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempDisposableSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";

import { createTestHarness } from "wrangler";
import { z } from "zod";

const LIMIT_MIB = 64;
const STARTUP_LIMIT_MS = 80;
const STARTUP_RUNS = 5;
const OUTPUT_DIR = "dist/worker";
const BUNDLE = `${OUTPUT_DIR}/worker.bundle`;
const BYTES_PER_UNIT = { B: 1, KiB: 1024, MiB: 1024 ** 2, GiB: 1024 ** 3 };
const BYTES_PER_MIB = 1024 ** 2;
const TOTAL_UPLOAD = /Total Upload: (?<amount>\d+(?:\.\d+)?) (?<unit>B|KiB|MiB|GiB)/u;
const IMPORT_PATH = "/import";

const UploadSchema = z.object({
  amount: z.coerce.number(),
  unit: z.enum(["B", "KiB", "MiB", "GiB"]),
});

const MetadataSchema = z.object({
  main_module: z.string(),
  compatibility_date: z.string(),
  compatibility_flags: z.array(z.string()).readonly(),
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

async function unpackBundle(directory: string) {
  const bytes = readFileSync(BUNDLE);
  const boundary = bytes.subarray(2, bytes.indexOf("\n")).toString().trim();
  const parts = await new Response(bytes, {
    headers: { "content-type": `multipart/form-data; boundary=${boundary}` },
  }).formData();
  const metadata = MetadataSchema.parse(JSON.parse(z.string().parse(parts.get("metadata"))));

  await Promise.all(
    [...parts].map(async ([name, part]) => {
      if (!(part instanceof Blob)) return;

      const path = join(directory, name);

      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, await part.bytes());
    }),
  );

  return metadata;
}

function runtimeCpuMs(): number {
  const children = readdirSync("/proc/self/task").flatMap((thread) =>
    readFileSync(`/proc/self/task/${thread}/children`, "utf8").split(" ").filter(Boolean),
  );
  const nanoseconds = children
    .filter((child) => readFileSync(`/proc/${child}/comm`, "utf8") === "workerd\n")
    .flatMap((child) =>
      readdirSync(`/proc/${child}/task`).map((thread) =>
        Number(readFileSync(`/proc/${child}/task/${thread}/schedstat`, "utf8").split(" ")[0]),
      ),
    )
    .reduce((sum, thread) => sum + thread, 0);

  return nanoseconds / 1_000_000;
}

async function importCpuMs(
  directory: string,
  probe: string,
  metadata: Readonly<z.infer<typeof MetadataSchema>>,
): Promise<number> {
  const server = createTestHarness({
    workers: [
      {
        config: {
          name: "startup-probe",
          main: probe,
          base_dir: directory,
          compatibility_date: metadata.compatibility_date,
          compatibility_flags: [...metadata.compatibility_flags],
          no_bundle: true,
          send_metrics: false,
          find_additional_modules: true,
          rules: [{ type: "ESModule", globs: ["**/*.mjs", "**/*.js"] }],
        },
      },
    ],
  });
  const request = async (path: string) => {
    const response = await server.fetch(path);
    const body = await response.text();

    if (!response.ok) throw new Error(`The startup probe answered ${response.status}: ${body}`);
  };

  try {
    await server.listen();
    await request("/");

    const before = runtimeCpuMs();

    await request(IMPORT_PATH);

    return runtimeCpuMs() - before;
  } finally {
    await server.close();
  }
}

async function startupCheck(): Promise<string | null> {
  using folder = mkdtempDisposableSync(`${OUTPUT_DIR}/startup-`);
  const directory = resolve(folder.path);
  const metadata = await unpackBundle(directory);
  const probe = join(directory, "startup-probe.mjs");

  writeFileSync(
    probe,
    `export default {
  async fetch(request) {
    if (new URL(request.url).pathname === "${IMPORT_PATH}") await import("./${metadata.main_module}");
    return new Response("ok");
  },
};
`,
  );

  const times: Array<number> = [];

  for (let run = 1; run <= STARTUP_RUNS; run += 1) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Runs side by side would count each other's CPU.
    const milliseconds = await importCpuMs(directory, probe, metadata);

    if (milliseconds <= 0) return "Worker startup measured no CPU time in workerd";

    times.push(milliseconds);
  }

  const median = times.toSorted((first, second) => first - second).at(Math.floor(times.length / 2));

  if (median === undefined) return "Worker startup produced no measurements";

  process.stdout.write(
    `Worker startup: ${times.map((time) => time.toFixed(1)).join(", ")} ms of CPU. Median ${median.toFixed(1)} ms, limit ${STARTUP_LIMIT_MS} ms\n`,
  );

  return median > STARTUP_LIMIT_MS
    ? `Worker startup exceeds its time limit. Profile it with: pnpm exec wrangler check startup --worker ${BUNDLE}`
    : null;
}

const failure = sizeCheck() ?? (await startupCheck());

if (failure !== null) {
  process.stderr.write(`${failure}\n`);
  process.exitCode = 1;
}
