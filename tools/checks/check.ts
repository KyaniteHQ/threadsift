import { spawn } from "node:child_process";
import { once } from "node:events";

const PART_MS = 5 * 60_000;

const CHAINS: ReadonlyArray<ReadonlyArray<string>> = [
  ["fmt:check"],
  ["check:extension", "lint"],
  ["check:size"],
  ["check:writes"],
  ["check:stored-state"],
  ["check:automation"],
  ["check:doc-refs"],
  ["check:versions"],
];

async function failureOf(part: string): Promise<string | null> {
  const child = spawn("pnpm", ["run", part], {
    stdio: ["ignore", "pipe", "pipe"],
    timeout: PART_MS,
  });
  const closed = once(child, "close");
  const output: Array<string> = [];

  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8").on("data", (chunk: string) => {
      output.push(chunk);
    });
  }

  await closed;

  if (child.exitCode === 0) return null;

  const stopped =
    child.signalCode === null
      ? ""
      : ` (${child.signalCode}; a part may take ${String(PART_MS / 60_000)} minutes)`;

  console.error(`\n--- ${part} failed${stopped} ---\n${output.join("")}`);

  return part;
}

async function failuresOf(chain: ReadonlyArray<string>): Promise<ReadonlyArray<string>> {
  const failures: Array<string> = [];

  for (const part of chain) {
    const failure = await failureOf(part);

    if (failure !== null) failures.push(failure);
  }

  return failures;
}

const failed = (await Promise.all(CHAINS.map((chain) => failuresOf(chain)))).flat();

if (failed.length === 0) {
  console.log(`check passed: ${CHAINS.flat().join(", ")}`);
} else {
  console.error(`\ncheck failed: ${failed.join(", ")}`);
  process.exitCode = 1;
}
