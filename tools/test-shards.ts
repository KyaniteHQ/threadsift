import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, globSync, statfsSync } from "node:fs";
import {
  mkdir,
  mkdtempDisposable,
  readFile,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { availableParallelism, tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { z } from "zod";

const fields = z.enum(["tests", "passed", "failed", "cancelled", "skipped", "todo"]);
const SecondsSchema = z.record(z.string(), z.number().nonnegative());
const WeightsSchema = z.record(z.string(), z.number().positive());
const SummarySchema = z.object({
  success: z.boolean(),
  counts: z.looseRecord(fields, z.int().nonnegative()),
  failures: z.string(),
  duration_ms: z.number().nonnegative(),
  seconds: SecondsSchema,
  proven: z.array(z.string()),
});
type Summary = z.infer<typeof SummarySchema>;

const NODE_DEFAULT_TEST_FILES =
  "test/**/{test,test/**/*,test-*,*[._-]test}.{js,mjs,cjs,ts,mts,cts}";
const testFiles = globSync(NODE_DEFAULT_TEST_FILES, {
  exclude: (name) => name === "node_modules",
}).toSorted();
const fileCount = testFiles.length;
const shardCount = z
  .string()
  .regex(/^[1-9]\d*$/u)
  .transform(Number)
  .pipe(z.int().max(fileCount));
const args = z.tuple([shardCount.optional()]).safeParse(process.argv.slice(2));
function nodeOptionTokens(value: string) {
  const tokens = value.match(/(?:"(?:\\.|[^"\\])*"|[^ "])+/gsu) ?? [];
  return tokens.map((token) =>
    token.replaceAll(/"((?:\\.|[^"\\])*)"/gsu, (_, quoted: string) =>
      quoted.replaceAll(/\\(.)/gsu, "$1"),
    ),
  );
}

const asksForGlobalSetup = nodeOptionTokens(process.env["NODE_OPTIONS"] ?? "").some(
  (token) => token.split("=", 1)[0]?.replaceAll("_", "-") === "--test-global-setup",
);
if (asksForGlobalSetup) {
  process.stderr.write(
    "pnpm test runs no global setup. Remove --test-global-setup from NODE_OPTIONS.\n",
  );
  process.exit(2);
}
if (fileCount === 0) {
  process.stderr.write("No test files found.\n");
  process.exit(1);
}
if (!args.success) {
  process.stderr.write(
    `Usage: pnpm test [1..${String(fileCount)}]. For one file, run node --test test/<file>.\n`,
  );
  process.exit(2);
}
const [count = Math.min(availableParallelism(), fileCount)] = args.data;
const SHARED_MEMORY = "/dev/shm";
const TMPFS_MAGIC = 0x01_02_19_94;
const MIN_SHARED_MEMORY_BYTES = 1024 ** 3;
const SCRATCH_PREFIX = "threadsift-shards-";
const ABANDONED_SCRATCH_AGE_MS = 60 * 60 * 1000;
const filesPerShard = Math.ceil(fileCount / count);
const SHARD_DEADLINE_MS = Math.max(10, filesPerShard) * 60 * 1000;
const WEIGHTS_FILE = new URL("./test-weights.json", import.meta.url);
const UNWEIGHED_FILE_SECONDS = 1;

function splitByWeight(weights: Readonly<z.infer<typeof WeightsSchema>>) {
  const weight = (file: string) => weights[file] ?? UNWEIGHED_FILE_SECONDS;
  const shards = Array.from({ length: count }, () => {
    const files: Array<string> = [];
    return { seconds: 0, files };
  });
  for (const file of testFiles.toSorted((left, right) => weight(right) - weight(left))) {
    const lightest = shards.reduce((best, shard) => (shard.seconds < best.seconds ? shard : best));
    lightest.files.push(file);
    lightest.seconds += weight(file);
  }
  return shards.map(({ files }) => files.toSorted());
}

function sharedMemoryFits(): boolean {
  if (!existsSync(SHARED_MEMORY)) return false;
  const { type, bavail, bsize } = statfsSync(SHARED_MEMORY);
  return type === TMPFS_MAGIC && bavail * bsize >= MIN_SHARED_MEMORY_BYTES;
}

async function removeAbandonedScratch(): Promise<void> {
  const cutoff = Date.now() - ABANDONED_SCRATCH_AGE_MS;
  const names = (await readdir(SHARED_MEMORY)).filter((name) => name.startsWith(SCRATCH_PREFIX));
  await Promise.all(
    names
      .map(async (name) => {
        const path = join(SHARED_MEMORY, name);
        const { mtimeMs } = await stat(path);
        if (mtimeMs < cutoff) await rm(path, { recursive: true, force: true });
      })
      .map((removal) => removal.catch(() => {})),
  );
}

async function scratchFolder() {
  if (sharedMemoryFits()) {
    try {
      await removeAbandonedScratch();
      return await mkdtempDisposable(join(SHARED_MEMORY, SCRATCH_PREFIX));
    } catch {
      return mkdtempDisposable(join(tmpdir(), SCRATCH_PREFIX));
    }
  }
  return mkdtempDisposable(join(tmpdir(), SCRATCH_PREFIX));
}

const shardFiles = splitByWeight(
  WeightsSchema.parse(JSON.parse(await readFile(WEIGHTS_FILE, "utf8"))),
);
await using directory = await scratchFolder();
const junitDir = z.string().min(1).safeParse(process.env["THREADSIFT_JUNIT_DIR"]).data;
if (junitDir !== undefined) await mkdir(junitDir, { recursive: true });
const shutdown = new AbortController();
let received: NodeJS.Signals | undefined;
const stop = () => {
  shutdown.abort();
};
const stopOn = (signal: NodeJS.Signals) => {
  received ??= signal;
  stop();
};
process.on("SIGINT", stopOn);
process.on("SIGTERM", stopOn);

type ShardEnd =
  | { readonly by: "deadline" }
  | { readonly by: "shutdown"; readonly signal: NodeJS.Signals }
  | { readonly by: "process"; readonly code: number | null; readonly signal: string | null };

function describeEnd(end: ShardEnd): string {
  if (end.by === "deadline") return `no result after ${String(SHARD_DEADLINE_MS / 60_000)} minutes`;
  if (end.by === "shutdown") return `stopped by ${end.signal}`;
  return end.signal === null ? `exit ${String(end.code)}` : `signal ${end.signal}`;
}

function startShard(index: number, files: ReadonlyArray<string>, destination: string) {
  const junitFile = junitDir === undefined ? "" : join(junitDir, `shard-${String(index + 1)}.xml`);
  const child = spawn(
    process.execPath,
    [fileURLToPath(new URL("./shard-run.ts", import.meta.url)), destination, junitFile, ...files],
    {
      stdio: ["ignore", "pipe", "pipe"],
      signal: shutdown.signal,
      env: { ...process.env, TMPDIR: directory.path },
    },
  );
  let overdue = false;
  const deadline = setTimeout(() => {
    overdue = true;
    child.kill("SIGKILL");
  }, SHARD_DEADLINE_MS);
  const ended = new Promise<ShardEnd>((resolve) => {
    child.once("close", (code, signal) => {
      clearTimeout(deadline);
      if (overdue) resolve({ by: "deadline" });
      else if (received === undefined) resolve({ by: "process", code, signal });
      else resolve({ by: "shutdown", signal: received });
    });
  });
  return { child, ended };
}

function countsLine(
  { tests, passed, failed, cancelled, skipped }: Readonly<Record<z.infer<typeof fields>, number>>,
  milliseconds: number,
): string {
  const seconds = (milliseconds / 1000).toFixed(1);
  return `${String(tests)} tests, ${String(passed)} pass, ${String(failed)} fail, ${String(cancelled)} cancelled, ${String(skipped)} skipped, ${seconds} s`;
}

async function runShard(files: ReadonlyArray<string>, index: number) {
  const shard = `${String(index + 1)}/${String(count)}`;
  const output: Array<string> = [];
  let summary: Summary | undefined;
  let status: string;
  let code: number | null = null;

  try {
    const destination = join(directory.path, String(index));
    const { child, ended } = startShard(index, files, destination);
    const failed = (error: Readonly<Error>) => {
      output.push(`${error.message}\n`);
      stop();
    };
    child.on("error", failed);
    for (const stream of child.pid === undefined ? [] : [child.stdout, child.stderr]) {
      stream
        .setEncoding("utf8")
        .on("data", (chunk: string) => {
          output.push(chunk);
        })
        .on("error", failed);
    }
    const end = await ended;
    if (end.by === "process") code = end.code;
    status = describeEnd(end);
    const raw = await readFile(destination, "utf8").catch(() => "");
    if (raw) summary = SummarySchema.parse(JSON.parse(raw));
  } catch (error) {
    stop();
    status = String(error);
  }

  const unproven = summary ? files.filter((file) => !summary.proven.includes(file)) : [];
  const passed =
    unproven.length === 0 &&
    code === 0 &&
    !shutdown.signal.aborted &&
    summary?.success === true &&
    summary.counts.failed === 0 &&
    summary.counts.cancelled === 0;
  const reported = summary?.failures ?? "";
  const unprovenLines = unproven.map((file) => `${file}: no test passed\n`).join("");
  const failure = passed
    ? null
    : `Shard ${shard} failed (${status})\n${unprovenLines}${reported === "" ? output.join("") : ""}${summary === undefined ? "Missing test summary" : reported}\n`;
  if (failure !== null && junitDir !== undefined) {
    await writeFile(join(junitDir, `shard-${String(index + 1)}.txt`), failure);
  }
  const line = summary ? countsLine(summary.counts, summary.duration_ms) : `no summary (${status})`;
  process.stdout.write(`shard ${shard}: ${line}\n`);
  return { summary, failure };
}

const started = performance.now();
const results = await Promise.all(shardFiles.map((files, index) => runShard(files, index)));
process.off("SIGINT", stopOn);
process.off("SIGTERM", stopOn);
for (const { failure } of results) {
  if (failure !== null) {
    process.stdout.write(failure);
    process.exitCode = 1;
  }
}
const totals = fields.options.map((field) => {
  const total = results.reduce((sum, { summary }) => sum + (summary?.counts[field] ?? 0), 0);
  const label = field === "passed" ? "pass" : field === "failed" ? "fail" : field;
  return `${label} ${String(total)}`;
});
const wall = ((performance.now() - started) / 1000).toFixed(2);
process.stdout.write(`total: ${totals.join(", ")}, wall ${wall} s\n`);
if (process.env["THREADSIFT_WEIGH_TESTS"] !== undefined && process.exitCode === undefined) {
  const weights = results
    .flatMap(({ summary }) => Object.entries(summary?.seconds ?? {}))
    .toSorted(([left], [right]) => left.localeCompare(right, "en"))
    .map(([file, seconds]) => [file, Math.max(1, Math.round(seconds * 10)) / 10]);
  const draft = new URL(`./test-weights.${randomUUID()}.tmp`, import.meta.url);
  try {
    await writeFile(draft, `${JSON.stringify(Object.fromEntries(weights), null, 2)}\n`);
    await rename(draft, WEIGHTS_FILE);
  } finally {
    await rm(draft, { force: true }).catch(() => {});
  }
}
