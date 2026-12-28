import { spawn } from "node:child_process";
import { once } from "node:events";

const PART_MS = 5 * 60_000;

const CHAINS: ReadonlyArray<ReadonlyArray<string>> = [
  ["fmt:check"],
  ["check:extension", "lint"],
  ["check:automation"],
  ["check:doc-refs"],
  ["check:core-layout"],
  ["check:stored-state"],
  ["check:styles"],
  ["check:focus"],
  ["check:type-scale"],
  ["check:lengths"],
  ["check:restated"],
  ["check:faces"],
  ["check:unicode"],
  ["check:versions"],
  ["check:writes"],
  ["check:bot-shell"],
  ["check:rejections"],
  ["check:extension-state"],
  ["check:store-listing"],
  ["check:tab-code"],
];

async function failureOf(part: string): Promise<string | null> {
  const child = spawn("pnpm", ["run", part], {
    stdio: ["ignore", "pipe", "pipe"],
    timeout: PART_MS,
  });
  const output: Array<string> = [];

  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8").on("data", (chunk: string) => {
      output.push(chunk);
    });
  }

  await once(child, "close");

  if (child.exitCode === 0) return null;

  console.error(`\n--- ${part} failed ---\n${output.join("")}`);

  return part;
}

async function failuresOf([part, ...rest]: ReadonlyArray<string>): Promise<ReadonlyArray<string>> {
  if (part === undefined) return [];

  const failure = await failureOf(part);
  const later = await failuresOf(rest);

  return failure === null ? later : [failure, ...later];
}

const failed = (await Promise.all(CHAINS.map((chain) => failuresOf(chain)))).flat();

if (failed.length === 0) {
  console.log(`check passed: ${CHAINS.flat().join(", ")}`);
} else {
  console.error(`\ncheck failed: ${failed.join(", ")}`);
  process.exitCode = 1;
}
