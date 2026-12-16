import {
  benchFor,
  applied,
  copyOfState,
  executed,
  nothingPending,
  plain,
} from "./upgrade-rehearsal-bench.ts";
import type { Bench } from "./upgrade-rehearsal-bench.ts";
import {
  integrityFindings,
  ledgerOf,
  ledgerRows,
  preflight,
  sqlFiles,
} from "./upgrade-rehearsal-checks.ts";
import { rowCounts, sameRows } from "./upgrade-rehearsal-compare.ts";
import { killedInStepOne } from "./upgrade-rehearsal-d1-kill.ts";
import { checked, refused } from "./upgrade-rehearsal-journal.ts";
import type { Context } from "./upgrade-rehearsal-journal.ts";
import { BASELINE_LEDGER_SQL } from "./upgrade-rehearsal-lab.ts";
import { sameText, unchangedFindings, wrong } from "./upgrade-rehearsal-prelude.ts";
import {
  COLLISION_SQL,
  SEED_DEFAULTS,
  STAGE_ONE_ACTIVITY_SQL,
  seedSql,
} from "./upgrade-rehearsal-seed.ts";
import { stepOneChecks, stepTwoChecks, switchChecks } from "./upgrade-rehearsal-verify.ts";
import { configFor, wrangler } from "./upgrade-rehearsal-wrangler.ts";

const OWNER_SQL = [
  "INSERT INTO owner (id, password_hash, created_at) VALUES (1, 'scrypt$synthetic', 1);",
  "INSERT INTO agent_tokens (name, digest, created_at, scopes) VALUES ('rehearsal', 'synthetic-digest', 1, '[\"read\"]');",
  "",
].join("\n");

function collisionScenario(bench: Readonly<Bench>): void {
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
  const through = copyOfState(bench, "collision-through-0012", trial.state);

  applied(
    bench,
    "collision copy: 0007 to 0012",
    configFor(bench.place, bench.lab.pre.folder("0012_guards_refusals.sql"), "through-0012"),
    through,
  );
  const snapshot = plain(through, "collision-0012.db");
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
      ...unchangedFindings(snapshot, after, { timestamps: false }),
      ...sameText(
        JSON.stringify(ledgerRows(damaged)),
        JSON.stringify(ledgerRows(after).slice(0, expected.ledger.length)),
        "a release ledger row (id, name, applied_at) changed",
      ),
    ],
    "one Wrangler call from the release state failed with a UNIQUE failure at 0013; its tables, counters, ledger ids and names and schema equal a copy that had 0007 to 0012 applied on their own; the release's own 7 ledger rows keep their applied_at, and the times of the 6 files applied by each call are not compared and may differ",
  );
}

function releaseChecks(bench: Readonly<Bench>): string {
  const { ctx, lab, place } = bench;
  const recovery = copyOfState(bench, "recovery-state");
  const release = plain(place, "release.db");
  const copy = plain(recovery, "recovery.db");

  checked(
    ctx.journal,
    "d1: preflight accepts the release database",
    preflight(release, { ledger: sqlFiles(lab.oldFolder), schema: lab.oldSchema }),
    "ledger, schema, integrity, unfinished work, comment ids and free space",
  );
  checked(
    ctx.journal,
    "d1: the recovery point equals the release database",
    [
      ...integrityFindings(copy),
      ...sameRows(rowCounts(release), rowCounts(copy)),
      ...unchangedFindings(release, copy),
    ],
    "a copy of the local D1 state folder taken with Wrangler stopped, not the application Export; every table, identity value, counter, ledger row and the schema equal; local D1 has no Time Travel",
  );

  return release;
}

async function stepOnePhase(bench: Readonly<Bench>, release: string): Promise<string> {
  const { ctx, lab, place, configs } = bench;

  collisionScenario(bench);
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

  return plain(place, "before-switch.db");
}

function candidateBeforeSwitch(bench: Readonly<Bench>, beforeSwitch: string): void {
  const trial = copyOfState(bench, "early-state");
  const early = wrangler(trial, bench.configs.candidate, ["migrations", "apply", "DB"]);
  const after = plain(trial, "early.db");

  checked(
    bench.ctx.journal,
    "d1: the candidate's files refuse a database still on the 29 files",
    [
      ...(early.status !== 0 && early.output.includes("already exists")
        ? []
        : wrong("no-refusal", `exit ${String(early.status)}: ${early.output.slice(-200)}`)),
      ...unchangedFindings(beforeSwitch, after),
    ],
    "exit non-zero with an already-exists failure on a copy; its ledger rows, schema, every table and counter equal the source",
  );
}

function switchPhase(bench: Readonly<Bench>, beforeSwitch: string): void {
  const { ctx, lab, place, configs } = bench;

  checked(
    ctx.journal,
    "d1: preflight accepts the 29-file database",
    preflight(beforeSwitch, { ledger: bench.names, schema: lab.preSchema }),
    "before the ledger switch",
  );
  candidateBeforeSwitch(bench, beforeSwitch);
  executed(bench, "baseline-ledger.sql", BASELINE_LEDGER_SQL);
  switchChecks(ctx, "d1", lab, { now: plain(place, "switched.db"), before: beforeSwitch });
  checked(
    ctx.journal,
    "d1: Wrangler lists nothing pending against the baseline alone",
    nothingPending(bench, configs.baseline),
    "No migrations to apply!",
  );
  applied(bench, "step 2: the candidate's files", configs.candidate);
  stepTwoChecks(ctx, "d1", lab, { now: plain(place, "final.db"), before: beforeSwitch });
}

export async function rehearseD1(ctx: Context): Promise<void> {
  const bench = benchFor(ctx);

  applied(bench, "release migrations 0000 to 0006", bench.configs.old);
  executed(bench, "seed.sql", `${seedSql({ ...SEED_DEFAULTS, items: ctx.items })}${OWNER_SQL}`);
  const release = releaseChecks(bench);

  switchPhase(bench, await stepOnePhase(bench, release));
}
