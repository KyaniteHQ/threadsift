import { spawnSync } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";

import { rehearseContainer } from "./upgrade-rehearsal-container.ts";
import { rehearseD1 } from "./upgrade-rehearsal-d1.ts";
import { failures, newJournal } from "./upgrade-rehearsal-journal.ts";
import type { Archives, Context } from "./upgrade-rehearsal-journal.ts";

const REPOSITORY = resolve(import.meta.dirname, "..");

const RELEASE = "85dc4a1d";

const USAGE =
  "Usage: node tools/upgrade-rehearsal.ts --work <new or empty folder outside the repository> [--items <n>] [--target container|d1|all] [--release <ref>] [--candidate <ref>]";

class Refused extends Error {}

function git(...args: ReadonlyArray<string>): string {
  const result = spawnSync("git", ["-C", REPOSITORY, ...args], {
    encoding: "utf8",
    maxBuffer: 1 << 30,
  });

  if (result.status !== 0) {
    throw new Refused(`git ${args.join(" ")} failed: ${result.stderr.trim()}`);
  }

  return result.stdout.trim();
}

function commitOf(ref: string): string {
  return git("rev-parse", "--verify", `${ref}^{commit}`);
}

function workFolder(path: string): string {
  const work = resolve(path);
  const inside = relative(REPOSITORY, work);

  if (!inside.startsWith("..") && !inside.startsWith(sep)) {
    throw new Refused(`${work} is inside the repository`);
  }

  if (work.includes(`${sep}private${sep}`) || work.includes(`${sep}.data${sep}`)) {
    throw new Refused(`${work} names a folder that can hold private data`);
  }

  mkdirSync(work, { recursive: true });

  if (readdirSync(work).length > 0) throw new Refused(`${work} is not empty`);

  return work;
}

function unpacked(commit: string, folder: string): string {
  mkdirSync(folder, { recursive: true });
  const archive = spawnSync("git", ["-C", REPOSITORY, "archive", "--format=tar", commit], {
    maxBuffer: 1 << 30,
  });

  if (archive.status !== 0) throw new Refused(`git archive ${commit} failed`);

  const extracted = spawnSync("tar", ["-x", "-C", folder], { input: archive.stdout });

  if (extracted.status !== 0) throw new Refused(`tar failed for ${commit}`);

  const installed = spawnSync(
    "pnpm",
    ["install", "--frozen-lockfile", "--prod", "--filter", "threadsift", "--ignore-scripts"],
    {
      cwd: folder,
      encoding: "utf8",
      env: { PATH: process.env["PATH"] ?? "", HOME: process.env["HOME"] ?? "" },
    },
  );

  if (installed.status !== 0) {
    throw new Refused(`pnpm install in ${folder} failed: ${installed.stderr}`);
  }

  return folder;
}

function archivesIn(work: string, release: string, candidate: string): Archives {
  const baseline = git(
    "log",
    "--diff-filter=A",
    "--format=%H",
    "-1",
    candidate,
    "--",
    "migrations/0000_baseline.sql",
  );

  return {
    old: unpacked(commitOf(release), join(work, "source", "release")),
    pre: unpacked(commitOf(`${baseline}^`), join(work, "source", "before-baseline")),
    candidate: unpacked(commitOf(candidate), join(work, "source", "candidate")),
  };
}

async function main(): Promise<number> {
  const { values } = parseArgs({
    options: {
      work: { type: "string" },
      items: { type: "string", default: "400" },
      target: { type: "string", default: "all" },
      release: { type: "string", default: RELEASE },
      candidate: { type: "string", default: "HEAD" },
    },
  });

  if (values.work === undefined) throw new Refused("name a work folder");

  const work = workFolder(values.work);
  const ctx: Context = {
    work,
    archives: archivesIn(work, values.release, values.candidate),
    items: Number(values.items),
    journal: newJournal(),
  };

  if (values.target !== "d1") await rehearseContainer(ctx);

  if (values.target !== "container") await rehearseD1(ctx);

  const entries = ctx.journal.list();

  writeFileSync(join(work, "report.json"), `${JSON.stringify(entries, null, 2)}\n`);

  for (const entry of entries) {
    process.stdout.write(`${entry.ok ? "ok  " : "FAIL"} ${entry.name}: ${entry.detail}\n`);
  }

  return failures(ctx.journal).length === 0 ? 0 : 1;
}

try {
  process.exitCode = await main();
} catch (error) {
  if (!(error instanceof Refused)) throw error;

  process.stderr.write(`upgrade-rehearsal: ${error.message}\n${USAGE}\n`);
  process.exitCode = 2;
}
