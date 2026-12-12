import { join } from "node:path";

import type { Applied } from "./upgrade-rehearsal-apply.ts";
import { fileDigest, preflight, sqlFiles } from "./upgrade-rehearsal-checks.ts";
import type { Expectation, Finding } from "./upgrade-rehearsal-checks.ts";
import { interruptions } from "./upgrade-rehearsal-interrupt.ts";
import { checked, gated, noted } from "./upgrade-rehearsal-journal.ts";
import type { Context } from "./upgrade-rehearsal-journal.ts";
import {
  BASELINE_LEDGER_SQL,
  inFolder,
  labFor,
  onCopy,
  runInTransaction,
  runSql,
} from "./upgrade-rehearsal-lab.ts";
import type { Lab } from "./upgrade-rehearsal-lab.ts";
import {
  PASSWORD,
  applyFrom,
  collisionForcedThrough,
  preflightScenarios,
  recoveryPoint,
  sameText,
  seedOldInstance,
  wrong,
} from "./upgrade-rehearsal-prelude.ts";
import type { Seeded } from "./upgrade-rehearsal-prelude.ts";
import { failedStart, itemView, sessionState, signIn } from "./upgrade-rehearsal-runtime.ts";
import { STAGE_ONE_ACTIVITY_SQL } from "./upgrade-rehearsal-seed.ts";
import { stepOneChecks, stepTwoChecks, switchChecks } from "./upgrade-rehearsal-verify.ts";

function timed(ctx: Readonly<Context>, label: string, applied: ReadonlyArray<Applied>): void {
  for (const step of applied) {
    noted(
      ctx.journal,
      `${label} ${step.name}`,
      `${step.ms.toFixed(1)} ms, file ${String(step.bytesBefore)} -> ${String(step.bytesAfter)} bytes, ${step.statements.join(", ") || "no statement kind counted"}`,
    );
  }

  const total = applied.reduce((sum, step) => sum + step.ms, 0);

  noted(ctx.journal, `${label} total`, `${total.toFixed(1)} ms, the write pause of the step`);
}

function stepOne(ctx: Readonly<Context>, lab: Readonly<Lab>, backup: string): void {
  timed(ctx, "container: step 1", applyFrom(lab.db, lab.pre, 7));
  stepOneChecks(ctx, "container", lab, { now: lab.db, before: backup });
}

async function stageOneBuild(
  ctx: Readonly<Context>,
  lab: Readonly<Lab>,
  seeded: Readonly<Seeded>,
): Promise<void> {
  const view = await onCopy(
    ctx,
    ctx.archives.pre,
    lab.db,
    async (runtime) =>
      `${await itemView(runtime, { token: seeded.token })}|${await sessionState(runtime)}`,
  );

  gated(
    ctx.journal,
    "container: the 29-file build serves the upgraded library",
    sameText(view, `${seeded.view}|signed-out, owner key needed`, "view or owner state differs"),
    "the token lists the same Items; the owner session state asks for an owner key",
  );
  runSql(lab.db, STAGE_ONE_ACTIVITY_SQL);
}

function ledgerSwitch(ctx: Readonly<Context>, lab: Readonly<Lab>, backup: string): void {
  const started = performance.now();

  runInTransaction(lab.db, BASELINE_LEDGER_SQL);
  noted(ctx.journal, "container: ledger switch", `${(performance.now() - started).toFixed(1)} ms`);
  switchChecks(ctx, "container", lab, { now: lab.db, before: backup });
}

async function stepTwo(
  ctx: Readonly<Context>,
  lab: Readonly<Lab>,
  seeded: Readonly<Seeded>,
  backup: string,
): Promise<void> {
  timed(ctx, "container: step 2", applyFrom(lab.db, lab.candidate, 1));
  stepTwoChecks(ctx, "container", lab, { now: lab.db, before: backup });
  const view = await onCopy(
    ctx,
    ctx.archives.candidate,
    lab.db,
    async (runtime) =>
      `${await itemView(runtime, { token: seeded.token })}|${await sessionState(runtime)}`,
  );

  gated(
    ctx.journal,
    "container: the candidate serves the upgraded library",
    sameText(view, `${seeded.view}|signed-out, owner key needed`, "view or owner state differs"),
    "token access and the owner-key requirement hold on the candidate runtime",
  );
}

async function refusedStart(
  archive: string,
  source: string,
  folder: string,
): Promise<ReadonlyArray<Finding>> {
  const copy = inFolder(source, folder);
  const file = join(copy, "threadsift.db");
  const digest = fileDigest(file);
  const refusal = await failedStart(archive, copy);

  return [
    ...(refusal?.startsWith("the runtime ended") === true && refusal.includes("already exists")
      ? []
      : wrong(
          "not-refused",
          `expected an exit on "already exists", got ${String(refusal).slice(0, 160)}`,
        )),
    ...sameText(digest, fileDigest(file), "the copy the runtime opened changed"),
  ];
}

async function rollback(
  ctx: Readonly<Context>,
  lab: Readonly<Lab>,
  backup: string,
  seeded: Readonly<Seeded>,
): Promise<void> {
  const folder = inFolder(backup, join(lab.dir, "rollback"));
  const view = await onCopy(ctx, ctx.archives.old, join(folder, "threadsift.db"), async (runtime) =>
    itemView(runtime, { cookie: await signIn(runtime, PASSWORD) }),
  );

  checked(
    ctx.journal,
    "container: the recovery point restores release 85dc4a1d without the application Export",
    sameText(view, seeded.view, "owner sign-in and list differ after the restore"),
    "file copy of the backup, release runtime boots, the old password signs in, every page of the list is equal",
  );
  checked(
    ctx.journal,
    "container: release 85dc4a1d refuses the upgraded database",
    await refusedStart(ctx.archives.old, lab.db, join(lab.dir, "old-on-new")),
    "the old runtime exits on 'already exists' and leaves the copy it opened unchanged, as the doc says",
  );
}

async function refusedBeforeSwitch(ctx: Readonly<Context>, lab: Readonly<Lab>): Promise<void> {
  checked(
    ctx.journal,
    "container: the candidate refuses a database whose ledger is not switched",
    await refusedStart(ctx.archives.candidate, lab.db, join(lab.dir, "early-start")),
    "exit at the first baseline statement with 'already exists'; the copy it opened is unchanged",
  );
}

export async function rehearseContainer(ctx: Readonly<Context>): Promise<void> {
  const lab = labFor(ctx, "container");
  const seeded = await seedOldInstance(ctx, lab);

  preflightScenarios(ctx, lab);
  const backup1 = recoveryPoint(ctx, lab, "release");

  collisionForcedThrough(ctx, lab);
  stepOne(ctx, lab, backup1);
  await refusedBeforeSwitch(ctx, lab);
  await stageOneBuild(ctx, lab, seeded);
  const expected: Expectation = {
    ledger: sqlFiles(join(ctx.archives.pre, "migrations")),
    schema: lab.preSchema,
  };

  gated(
    ctx.journal,
    "container: preflight accepts the 29-file database",
    preflight(lab.db, expected),
    "before the ledger switch",
  );
  const backup2 = recoveryPoint(ctx, lab, "before-switch");

  ledgerSwitch(ctx, lab, backup2);
  await stepTwo(ctx, lab, seeded, backup2);
  interruptions(ctx, { lab, backup1, backup2 });
  await rollback(ctx, lab, backup1, seeded);
}
