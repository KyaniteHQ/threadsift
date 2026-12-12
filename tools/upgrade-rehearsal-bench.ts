import { cpSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { sqlFiles } from "./upgrade-rehearsal-checks.ts";
import type { Finding } from "./upgrade-rehearsal-checks.ts";
import { checked } from "./upgrade-rehearsal-journal.ts";
import type { Context } from "./upgrade-rehearsal-journal.ts";
import { backedUp, labFor } from "./upgrade-rehearsal-lab.ts";
import type { Lab } from "./upgrade-rehearsal-lab.ts";
import { wrong } from "./upgrade-rehearsal-prelude.ts";
import { configFor, sqliteOf, wrangler } from "./upgrade-rehearsal-wrangler.ts";
import type { Place } from "./upgrade-rehearsal-wrangler.ts";

export interface Bench {
  readonly ctx: Context;
  readonly lab: Lab;
  readonly place: Place;
  readonly configs: Readonly<Record<"old" | "pre" | "baseline" | "candidate", string>>;
  readonly names: ReadonlyArray<string>;
}

export function plain(place: Readonly<Place>, name: string): string {
  const target = join(place.dir, name);

  rmSync(target, { force: true });

  return backedUp(sqliteOf(place), target);
}

export function applied(
  bench: Readonly<Bench>,
  label: string,
  config: string,
  place: Readonly<Place> = bench.place,
): void {
  const result = wrangler(place, config, ["migrations", "apply", "DB"]);

  checked(
    bench.ctx.journal,
    `d1: ${label}`,
    result.status === 0
      ? []
      : wrong("exit", `exit ${String(result.status)}: ${result.output.slice(-400)}`),
    `wrangler d1 migrations apply --local took ${result.ms.toFixed(0)} ms in all, Wrangler's own start included, exit ${String(result.status)}`,
  );
}

export function executed(
  bench: Readonly<Bench>,
  file: string,
  sql: string,
  place: Readonly<Place> = bench.place,
): void {
  const path = join(bench.lab.dir, file);

  writeFileSync(path, sql);
  const result = wrangler(place, bench.configs.old, ["execute", "DB", "--file", path]);

  if (result.status !== 0) throw new Error(`${file} failed: ${result.output.slice(-400)}`);
}

export function copyOfState(
  bench: Readonly<Bench>,
  name: string,
  source = bench.place.state,
): Place {
  const state = join(bench.lab.dir, name);

  rmSync(state, { recursive: true, force: true });
  cpSync(source, state, { recursive: true });

  return { dir: bench.lab.dir, state };
}

export function nothingPending(bench: Readonly<Bench>, config: string): ReadonlyArray<Finding> {
  const result = wrangler(bench.place, config, ["migrations", "list", "DB"]);

  return result.output.includes("No migrations to apply!")
    ? []
    : wrong("pending", result.output.slice(-200));
}

function migrationsOf(archive: string): string {
  return join(archive, "migrations");
}

export function benchFor(ctx: Readonly<Context>): Bench {
  const lab = labFor(ctx, "d1");
  const place = { dir: lab.dir, state: join(lab.dir, "state") };

  return {
    ctx,
    lab,
    place,
    names: sqlFiles(migrationsOf(ctx.archives.pre)),
    configs: {
      old: configFor(place, lab.oldFolder, "old"),
      pre: configFor(place, migrationsOf(ctx.archives.pre), "pre"),
      baseline: configFor(place, lab.candidate.folder("0000_baseline.sql"), "baseline"),
      candidate: configFor(place, migrationsOf(ctx.archives.candidate), "candidate"),
    },
  };
}
