import { cpSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import {
  integrityFindings,
  ledgerOf,
  preflight,
  schemaBuiltFrom,
  schemaOf,
  sqlFiles,
} from "./upgrade-rehearsal-checks.ts";
import type { Finding } from "./upgrade-rehearsal-checks.ts";
import { contentFindings } from "./upgrade-rehearsal-compare.ts";
import { checked, noted, refused } from "./upgrade-rehearsal-journal.ts";
import type { Context } from "./upgrade-rehearsal-journal.ts";
import { BASELINE_LEDGER_SQL, backedUp, labFor } from "./upgrade-rehearsal-lab.ts";
import type { Lab } from "./upgrade-rehearsal-lab.ts";
import { sameText, wrong } from "./upgrade-rehearsal-prelude.ts";
import {
  COLLISION_SQL,
  SEED_DEFAULTS,
  STAGE_ONE_ACTIVITY_SQL,
  seedSql,
} from "./upgrade-rehearsal-seed.ts";
import { stepOneChecks, stepTwoChecks, switchChecks } from "./upgrade-rehearsal-verify.ts";
import { configFor, killedAfterFiles, sqliteOf, wrangler } from "./upgrade-rehearsal-wrangler.ts";
import type { Place } from "./upgrade-rehearsal-wrangler.ts";

const OWNER_SQL = [
  "INSERT INTO owner (id, password_hash, created_at) VALUES (1, 'scrypt$synthetic', 1);",
  "INSERT INTO agent_tokens (name, digest, created_at, scopes) VALUES ('rehearsal', 'synthetic-digest', 1, '[\"read\"]');",
  "",
].join("\n");

const KILL_POINTS = [3, 12];

interface Bench {
  readonly ctx: Context;
  readonly lab: Lab;
  readonly place: Place;
  readonly configs: Readonly<Record<"old" | "pre" | "baseline" | "candidate", string>>;
  readonly names: ReadonlyArray<string>;
}

function plain(place: Readonly<Place>, name: string): string {
  const target = join(place.dir, name);

  rmSync(target, { force: true });

  return backedUp(sqliteOf(place), target);
}

function applied(
  bench: Readonly<Bench>,
  label: string,
  config: string,
  place: Readonly<Place> = bench.place,
): void {
  const result = wrangler(place, config, ["migrations", "apply", "DB"]);

  noted(
    bench.ctx.journal,
    `d1: ${label}`,
    `wrangler d1 migrations apply --local took ${result.ms.toFixed(0)} ms in all, Wrangler's own start included, exit ${String(result.status)}`,
  );

  if (result.status !== 0) throw new Error(`${label} failed: ${result.output.slice(-400)}`);
}

function executed(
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

function copyOfState(bench: Readonly<Bench>, name: string, source = bench.place.state): Place {
  const state = join(bench.lab.dir, name);

  rmSync(state, { recursive: true, force: true });
  cpSync(source, state, { recursive: true });

  return { dir: bench.lab.dir, state };
}

function nothingPending(bench: Readonly<Bench>, config: string): ReadonlyArray<Finding> {
  const result = wrangler(bench.place, config, ["migrations", "list", "DB"]);

  return result.output.includes("No migrations to apply!")
    ? []
    : wrong("pending", result.output.slice(-200));
}

function collisionScenario(bench: Readonly<Bench>, release: string): void {
  const expected = { ledger: sqlFiles(bench.lab.oldFolder), schema: bench.lab.oldSchema };
  const trial = copyOfState(bench, "collision-state");

  executed(bench, "collision.sql", COLLISION_SQL, trial);
  const damaged = plain(trial, "collision.db");

  refused(
    bench.ctx.journal,
    "d1: preflight refuses comment ids that collide after normalization",
    preflight(damaged, expected),
    "comment-id-collision",
  );
  checked(
    bench.ctx.journal,
    "d1: preflight accepts the release database",
    preflight(release, expected),
    "ledger, schema, integrity, unfinished work, comment ids and free space",
  );

  const forced = wrangler(trial, bench.configs.pre, ["migrations", "apply", "DB"]);
  const after = plain(trial, "collision-after.db");

  checked(
    bench.ctx.journal,
    "d1: an unchecked collision fails 0013 and Wrangler keeps the earlier files",
    [
      ...(forced.status !== 0 && forced.output.includes("UNIQUE")
        ? []
        : wrong("no-failure", forced.output.slice(-200))),
      ...sameText(ledgerOf(after).at(-1) ?? "", "0012_guards_refusals.sql", "ledger end"),
      ...contentFindings(damaged, after, false),
    ],
    "exit non-zero with a UNIQUE failure; the ledger stops at 0012 and no earlier row changed",
  );
}

async function killedStep(
  bench: Readonly<Bench>,
  size: number,
  expected: string,
): Promise<ReadonlyArray<Finding>> {
  const trial = copyOfState(bench, "kill-state", join(bench.lab.dir, "recovery-state"));

  const kill = await killedAfterFiles(trial, bench.configs.pre, size);

  if (!kill.killed) return wrong("not-killed", kill.detail);

  const killed = plain(trial, "killed.db");
  const ledger = ledgerOf(killed);
  const last = ledger.at(-1) ?? "";
  const afterKill = [
    ...sameText(
      ledger.join(),
      bench.names.slice(0, ledger.length).join(),
      `ledger after a kill at ${String(size)} is no prefix`,
    ),
    ...sameText(
      schemaOf(killed),
      schemaBuiltFrom(bench.lab.pre.folder(last)),
      `schema after a kill at ${String(size)} is not that of ${last}`,
    ),
    ...integrityFindings(killed),
  ];

  wrangler(trial, bench.configs.pre, ["migrations", "apply", "DB"]);
  const rerun = plain(trial, "rerun.db");

  return [
    ...afterKill,
    ...sameText(ledgerOf(rerun).join(), ledgerOf(expected).join(), "ledger after the rerun"),
    ...sameText(schemaOf(rerun), schemaOf(expected), "schema after the rerun"),
    ...contentFindings(expected, rerun, false),
  ];
}

async function killedInStepOne(bench: Readonly<Bench>, afterOne: string): Promise<void> {
  const found: Array<Finding> = [];

  for (const size of KILL_POINTS) {
    // oxlint-disable-next-line eslint/no-await-in-loop -- Each kill needs the previous Wrangler process group gone.
    found.push(...(await killedStep(bench, size, afterOne)));
  }

  checked(
    bench.ctx.journal,
    "d1: SIGKILL of Wrangler inside step 1 leaves a prefix of the files, and a rerun reaches the same result",
    found,
    `killed after ${KILL_POINTS.join(" and ")} files were reported done; the ledger is a prefix, the schema is that prefix's, and a rerun equals the uninterrupted run`,
  );
}

function migrationsOf(archive: string): string {
  return join(archive, "migrations");
}

function benchFor(ctx: Context): Bench {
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

export async function rehearseD1(ctx: Context): Promise<void> {
  const bench = benchFor(ctx);
  const { lab, place, configs } = bench;

  applied(bench, "release migrations 0000 to 0006", configs.old);
  executed(bench, "seed.sql", `${seedSql({ ...SEED_DEFAULTS, items: ctx.items })}${OWNER_SQL}`);
  const recovery = copyOfState(bench, "recovery-state");
  const release = plain(place, "release.db");

  checked(
    ctx.journal,
    "d1: the recovery point equals the release database",
    [
      ...integrityFindings(plain(recovery, "recovery.db")),
      ...contentFindings(release, join(lab.dir, "recovery.db"), false),
    ],
    "a copy of the local D1 state folder taken with Wrangler stopped, not the application Export; local D1 has no Time Travel",
  );
  collisionScenario(bench, release);
  applied(bench, "step 1: 0007 to 0028", configs.pre);
  const afterOne = plain(place, "after-step-1.db");

  stepOneChecks(ctx, "d1", lab, { now: afterOne, before: release });
  checked(
    ctx.journal,
    "d1: Wrangler lists nothing pending on the 29 files",
    nothingPending(bench, configs.pre),
    "No migrations to apply!",
  );
  await killedInStepOne(bench, afterOne);
  executed(bench, "activity.sql", STAGE_ONE_ACTIVITY_SQL);
  const beforeSwitch = plain(place, "before-switch.db");

  checked(
    ctx.journal,
    "d1: preflight accepts the 29-file database",
    preflight(beforeSwitch, { ledger: bench.names, schema: lab.preSchema }),
    "before the ledger switch",
  );
  executed(bench, "baseline-ledger.sql", BASELINE_LEDGER_SQL);
  switchChecks(ctx, "d1", lab, { now: plain(place, "switched.db"), before: beforeSwitch });
  checked(
    ctx.journal,
    "d1: Wrangler lists nothing pending against the baseline alone",
    nothingPending(bench, configs.baseline),
    "No migrations to apply!",
  );
  applied(bench, "step 2: 0001 to 0003", configs.candidate);
  stepTwoChecks(ctx, "d1", lab, { now: plain(place, "final.db"), before: beforeSwitch });
}
