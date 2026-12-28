import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";

import { inScratch } from "../sample-instance/scratch.ts";
import { RESULTS_FOLDER, comparison, runIn } from "./recording.ts";
import type { Difference } from "./recording.ts";

const ROOT = join(import.meta.dirname, "..", "..");

const CONFIG = "tools/compare-results/vitest.config.ts";

const VITEST = "node_modules/vitest/vitest.mjs";

const USAGE = "Usage: pnpm run compare:results <commit with the old code> [test file ...]";

const RUN_MS = 30 * 60_000;

const PREPARE_MS = 10 * 60_000;

const LINE_SHOWN = 300;
const LINE_BEFORE_CHANGE = 100;
const LINES_SHOWN = 3;
const DIFFERENCES_SHOWN = 40;

function git(...args: ReadonlyArray<string>): void {
  execFileSync("git", args, {
    cwd: ROOT,
    stdio: ["ignore", "ignore", "inherit"],
    timeout: PREPARE_MS,
  });
}

function oldCheckout(commit: string, checkout: string): void {
  git("worktree", "add", "--detach", checkout, commit);
  execFileSync("pnpm", ["install", "--frozen-lockfile", "--prefer-offline", "--ignore-scripts"], {
    cwd: checkout,
    stdio: ["ignore", process.stderr, "inherit"],
    timeout: PREPARE_MS,
  });

  for (const folder of ["test", "tools/compare-results"]) {
    rmSync(join(checkout, folder), { recursive: true, force: true });
    cpSync(join(ROOT, folder), join(checkout, folder), { recursive: true });
  }
}

async function recorded(checkout: string, results: string, tests: ReadonlyArray<string>) {
  mkdirSync(results);

  const child = spawn(process.execPath, [VITEST, "run", "--config", CONFIG, ...tests], {
    cwd: checkout,
    env: { ...process.env, [RESULTS_FOLDER]: results },
    stdio: ["ignore", process.stderr, "inherit"],
    timeout: RUN_MS,
  });

  await once(child, "close");

  return { run: runIn(results), passed: child.exitCode === 0 };
}

function firstChange(line: string, other = ""): number {
  let at = 0;

  while (at < line.length && line[at] === other[at]) at += 1;

  return Math.max(0, at - LINE_BEFORE_CHANGE);
}

const listed = (title: string, names: ReadonlyArray<string>) =>
  names.length === 0 ? [] : [`${title}: ${String(names.length)}`, ...names.map((n) => `  ${n}`)];

const changedLines = (lines: ReadonlyArray<string>, others: ReadonlyArray<string>) =>
  lines.flatMap((line, at) => (line === others[at] ? [] : [{ line, other: others[at] }]));

const shown = (sign: string, lines: ReadonlyArray<string>, others: ReadonlyArray<string>) =>
  changedLines(lines, others)
    .slice(0, LINES_SHOWN)
    .map(({ line, other }) => {
      const from = firstChange(line, other);

      return `  ${sign} ${from === 0 ? "" : "…"}${line.slice(from, from + LINE_SHOWN)}`;
    });

const told = ({ instance, part, before, after }: Difference) =>
  [`\n${instance} | ${part}`, ...shown("-", before, after), ...shown("+", after, before)].join(
    "\n",
  );

async function compare(commit: string, tests: ReadonlyArray<string>): Promise<void> {
  await inScratch("threadsift-compare-results-", async (scratch, held) => {
    const old = held.own(join(scratch, "old"), "old checkout", (checkout) => {
      git("worktree", "remove", "--force", checkout);

      return Promise.resolve();
    });

    oldCheckout(commit, old);

    const before = await recorded(old, join(scratch, "before-1"), tests);
    const after = await recorded(ROOT, join(scratch, "after-1"), tests);
    const beforeAgain = await recorded(old, join(scratch, "before-2"), tests);
    const afterAgain = await recorded(ROOT, join(scratch, "after-2"), tests);

    const { compared, same, missing, notJudged, differences } = comparison([
      before.run,
      beforeAgain.run,
      after.run,
      afterAgain.run,
    ]);
    const allPassed = [before, after, beforeAgain, afterAgain].every(({ passed }) => passed);

    console.log(
      [
        ...listed("Not compared, because a run did not record them", missing),
        ...listed("Not judged, because two runs of the old code differ", notJudged),
        ...differences.slice(0, DIFFERENCES_SHOWN).map((difference) => told(difference)),
        `\n${String(compared)} Instances compared: ${String(same)} parts equal, ${String(differences.length)} different, ${String(notJudged.length)} not judged`,
        ...(allPassed ? [] : ["A run had failing tests; see above."]),
      ].join("\n"),
    );

    if (compared === 0 || missing.length > 0 || differences.length > 0 || !allPassed) {
      process.exitCode = 1;
    }
  });
}

const [commit, ...tests] = process.argv.slice(2);

if (commit === undefined) {
  console.error(USAGE);
  process.exitCode = 2;
} else {
  await compare(commit, tests);
}
