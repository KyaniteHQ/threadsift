import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdirSync, readFileSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";

import { inScratch } from "../sample-instance/scratch.ts";
import { RESULTS_FOLDER, comparison, runIn } from "./recording.ts";
import type { Difference } from "./recording.ts";

const ROOT = join(import.meta.dirname, "..", "..");

const CONFIG = "tools/compare-results/vitest.config.ts";

const VITEST = "node_modules/vitest/vitest.mjs";

const INSTALLED = ["node_modules", "extension/node_modules"];

const USAGE = "Usage: pnpm run compare:results <commit with the old code> [test file ...]";

const LINE_SHOWN = 300;
const LINE_BEFORE_CHANGE = 100;
const LINES_SHOWN = 3;
const DIFFERENCES_SHOWN = 40;

function git(...args: ReadonlyArray<string>): void {
  execFileSync("git", args, { cwd: ROOT, stdio: ["ignore", "ignore", "inherit"] });
}

function installInto(checkout: string): void {
  const [ours, theirs] = [ROOT, checkout].map((at) =>
    readFileSync(join(at, "pnpm-lock.yaml"), "utf8"),
  );

  if (ours === theirs) {
    for (const folder of INSTALLED) symlinkSync(join(ROOT, folder), join(checkout, folder));
  } else {
    execFileSync("pnpm", ["install", "--frozen-lockfile", "--ignore-scripts"], {
      cwd: checkout,
      stdio: ["ignore", process.stderr, "inherit"],
    });
  }
}

function oldCheckout(commit: string, checkout: string): void {
  git("worktree", "add", "--detach", checkout, commit);
  installInto(checkout);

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
  });

  await once(child, "close");

  return { run: runIn(results), passed: child.exitCode === 0 };
}

function firstChange(line: string, other = ""): number {
  let at = 0;

  while (at < line.length && line[at] === other[at]) at += 1;

  return Math.max(0, at - LINE_BEFORE_CHANGE);
}

const shown = (sign: string, lines: ReadonlyArray<string>, others: ReadonlyArray<string>) =>
  lines.slice(0, LINES_SHOWN).map((line, index) => {
    const from = firstChange(line, others[index]);

    return `  ${sign} ${from === 0 ? "" : "…"}${line.slice(from, from + LINE_SHOWN)}`;
  });

const listed = (title: string, names: ReadonlyArray<string>) =>
  names.length === 0 ? [] : [`${title}: ${String(names.length)}`, ...names.map((n) => `  ${n}`)];

const told = ({ instance, part, removed, added }: Difference) =>
  [`\n${instance} | ${part}`, ...shown("-", removed, added), ...shown("+", added, removed)].join(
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

    const { compared, same, missing, unstable, differences } = comparison(
      [before.run, beforeAgain.run],
      [after.run, afterAgain.run],
    );
    const allPassed = [before, after, beforeAgain, afterAgain].every(({ passed }) => passed);

    console.log(
      [
        ...listed("Not compared, because a run did not record them", missing),
        ...listed("Not judged, because two runs of the same code differ", unstable),
        ...differences.slice(0, DIFFERENCES_SHOWN).map((difference) => told(difference)),
        `\n${String(compared)} Instances compared: ${String(same)} parts equal, ${String(differences.length)} different, ${String(unstable.length)} not judged`,
        ...(allPassed ? [] : ["A run had failing tests; see above."]),
      ].join("\n"),
    );

    if (compared === 0 || differences.length > 0 || !allPassed) process.exitCode = 1;
  });
}

const [commit, ...tests] = process.argv.slice(2);

if (commit === undefined) {
  console.error(USAGE);
  process.exitCode = 2;
} else {
  await compare(commit, tests);
}
