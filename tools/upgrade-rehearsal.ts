import { spawnSync } from "node:child_process";
import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseArgs } from "node:util";

import { rehearseContainer } from "./upgrade-rehearsal-container.ts";
import { rehearseD1 } from "./upgrade-rehearsal-d1.ts";
import { Stopped, failures, newJournal, noted } from "./upgrade-rehearsal-journal.ts";
import type { Archives, Context } from "./upgrade-rehearsal-journal.ts";
import { installedSignalHandlers, liveStops } from "./x-api-probe-process.ts";

const REPOSITORY = resolve(import.meta.dirname, "..");

const RELEASE = "85dc4a1d";

const MIN_ITEMS = 40;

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
  const requested = resolve(path);

  mkdirSync(dirname(requested), { recursive: true });
  const work = join(realpathSync(dirname(requested)), basename(requested));
  const inside = relative(realpathSync(REPOSITORY), work);

  if (!inside.startsWith("..") && !isAbsolute(inside)) {
    throw new Refused(`${work} is inside the repository`);
  }

  if (work.includes(`${sep}private${sep}`) || work.includes(`${sep}.data${sep}`)) {
    throw new Refused(`${work} names a folder that can hold private data`);
  }

  try {
    mkdirSync(work, { mode: 0o700 });
  } catch {
    throw new Refused(`${work} exists already; name a folder this run creates`);
  }

  return work;
}

function packageStores(): ReadonlyArray<string> {
  const store = spawnSync("pnpm", ["store", "path"], { encoding: "utf8" }).stdout.trim();
  const cache = join(process.env["XDG_CACHE_HOME"] ?? join(homedir(), ".cache"), "pnpm");
  return ["--store-dir", store, "--cache-dir", cache];
}

function unpacked(commit: string, folder: string, stores: ReadonlyArray<string>): string {
  mkdirSync(folder, { recursive: true });
  const archive = spawnSync("git", ["-C", REPOSITORY, "archive", "--format=tar", commit], {
    maxBuffer: 1 << 30,
  });

  if (archive.status !== 0) throw new Refused(`git archive ${commit} failed`);

  const extracted = spawnSync("tar", ["-x", "-C", folder], { input: archive.stdout });

  if (extracted.status !== 0) throw new Refused(`tar failed for ${commit}`);

  const installed = spawnSync(
    "pnpm",
    [
      "install",
      "--offline",
      "--frozen-lockfile",
      "--prod",
      "--filter",
      "threadsift",
      "--ignore-scripts",
      ...stores,
    ],
    {
      cwd: folder,
      encoding: "utf8",
      env: {
        PATH: process.env["PATH"] ?? "",
        HOME: join(dirname(folder), "home"),
        npm_config_userconfig: join(dirname(folder), "home", "empty.npmrc"),
        npm_config_globalconfig: join(dirname(folder), "home", "empty.npmrc"),
      },
    },
  );

  if (installed.status !== 0) {
    throw new Refused(
      `the dependencies of ${commit} are not in the local pnpm store, and the rehearsal does not reach the network. Run pnpm install --frozen-lockfile in a checkout of that commit first: ${installed.stderr.slice(-300)}`,
    );
  }

  return folder;
}

function revisionsOf(release: string, candidate: string): Archives {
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
    old: commitOf(release),
    pre: commitOf(`${baseline}^`),
    candidate: commitOf(candidate),
  };
}

function archivesIn(work: string, revisions: Archives): Archives {
  const stores = packageStores();
  const home = join(work, "source", "home");

  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, "empty.npmrc"), "");
  const source = (name: string) => join(work, "source", name);

  return {
    old: unpacked(revisions.old, source("release"), stores),
    pre: unpacked(revisions.pre, source("before-baseline"), stores),
    candidate: unpacked(revisions.candidate, source("candidate"), stores),
  };
}

const TARGETS = new Set(["container", "d1", "all"]);

async function rehearsal(ctx: Readonly<Context>, target: string): Promise<void> {
  noted(
    ctx.journal,
    "revisions",
    `release ${ctx.revisions.old}, before the baseline ${ctx.revisions.pre}, candidate ${ctx.revisions.candidate}`,
  );

  try {
    if (target !== "d1") await rehearseContainer(ctx);

    if (target !== "container") await rehearseD1(ctx);
  } catch (error) {
    if (!(error instanceof Stopped)) throw error;
  } finally {
    await Promise.allSettled([...liveStops].map((stop) => stop()));
  }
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
  const items = Number(values.items);

  if (values.work === undefined) throw new Refused("name a work folder");

  if (!TARGETS.has(values.target) || !Number.isInteger(items) || items < MIN_ITEMS) {
    throw new Refused(
      `--target is container, d1 or all, and --items is a whole number of at least ${String(MIN_ITEMS)}`,
    );
  }

  installedSignalHandlers();
  const revisions = revisionsOf(values.release, values.candidate);
  const work = workFolder(values.work);
  const ctx: Context = {
    work,
    archives: archivesIn(work, revisions),
    revisions,
    items,
    journal: newJournal(),
  };

  try {
    await rehearsal(ctx, values.target);
  } finally {
    writeFileSync(join(work, "report.json"), `${JSON.stringify(ctx.journal.list(), null, 2)}\n`);

    for (const entry of ctx.journal.list()) {
      process.stdout.write(`${entry.ok ? "ok  " : "FAIL"} ${entry.name}: ${entry.detail}\n`);
    }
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
