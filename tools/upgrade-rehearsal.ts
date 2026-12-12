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

const OFFLINE_GIT = { ...process.env, GIT_NO_LAZY_FETCH: "1" };

function git(...args: ReadonlyArray<string>): string {
  const result = spawnSync("git", ["-C", REPOSITORY, ...args], {
    encoding: "utf8",
    env: OFFLINE_GIT,
    maxBuffer: 1 << 30,
  });

  if (result.status !== 0) {
    throw new Refused(
      `git ${args.join(" ")} failed: ${result.error?.message ?? result.stderr.trim()}`,
    );
  }

  return result.stdout.trim();
}

function commitOf(ref: string): string {
  return git("rev-parse", "--verify", `${ref}^{commit}`);
}

function realParent(requested: string): string {
  try {
    return realpathSync(dirname(requested));
  } catch {
    throw new Refused(`the parent folder of ${requested} must exist`);
  }
}

function insideRepository(work: string): boolean {
  const inside = relative(realpathSync(REPOSITORY), work);

  return inside === "" || !(inside === ".." || inside.startsWith(`..${sep}`) || isAbsolute(inside));
}

function workFolder(path: string): string {
  const requested = resolve(path);
  const work = join(realParent(requested), basename(requested));

  if (insideRepository(work)) throw new Refused(`${work} is inside the repository`);

  if (work.split(sep).some((part) => part === "private" || part === ".data")) {
    throw new Refused(`${work} names a folder that can hold private data`);
  }

  try {
    mkdirSync(work, { mode: 0o700 });
  } catch {
    throw new Refused(`${work} exists already; name a folder this run creates`);
  }

  return work;
}

const NO_COREPACK_NETWORK = "0";

function cacheHome(): string {
  return process.env["XDG_CACHE_HOME"] ?? join(homedir(), ".cache");
}

function corepackHome(): string {
  return process.env["COREPACK_HOME"] ?? join(cacheHome(), "node", "corepack");
}

function packageStores(): ReadonlyArray<string> {
  const found = spawnSync("pnpm", ["store", "path"], {
    encoding: "utf8",
    env: { ...process.env, COREPACK_ENABLE_NETWORK: NO_COREPACK_NETWORK },
  });
  const store = found.stdout?.trim() ?? "";

  if (found.error !== undefined || found.status !== 0 || store === "") {
    throw new Refused(
      `pnpm store path failed, so the local store is unknown (Corepack's network is off): ${found.error?.message ?? found.stderr.slice(-300)}`,
    );
  }

  return ["--store-dir", store, "--cache-dir", join(cacheHome(), "pnpm")];
}

function unpacked(commit: string, folder: string, stores: ReadonlyArray<string>): string {
  mkdirSync(folder, { recursive: true });
  const archive = spawnSync("git", ["-C", REPOSITORY, "archive", "--format=tar", commit], {
    env: OFFLINE_GIT,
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
        COREPACK_ENABLE_NETWORK: NO_COREPACK_NETWORK,
        COREPACK_HOME: corepackHome(),
        HOME: join(dirname(folder), "home"),
        npm_config_userconfig: join(dirname(folder), "home", "empty.npmrc"),
        npm_config_globalconfig: join(dirname(folder), "home", "empty.npmrc"),
      },
    },
  );

  if (installed.status !== 0) {
    throw new Refused(
      `the offline install of ${commit} failed. Its pnpm (through Corepack, network off, cache ${corepackHome()}) and its dependencies must already be on this machine; run pnpm install --frozen-lockfile in a checkout of that commit first: ${installed.stderr.slice(-300)}`,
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
    if (!(error instanceof Stopped)) {
      ctx.journal.add({
        name: "the rehearsal stopped on an error",
        ok: false,
        detail:
          error instanceof Error ? error.message.slice(0, 600) : "an error that is not an Error",
      });
    }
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
