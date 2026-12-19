import { copyFileSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import { appliedThrough, killedMidMigration } from "./upgrade-rehearsal-apply.ts";
import type { Prefixes } from "./upgrade-rehearsal-apply.ts";
import { integrityFindings, ledgerRows, schemaOf } from "./upgrade-rehearsal-checks.ts";
import type { Finding } from "./upgrade-rehearsal-checks.ts";
import { contentFindings, counterFindings, identitySkips } from "./upgrade-rehearsal-compare.ts";
import { checked } from "./upgrade-rehearsal-journal.ts";
import type { Context } from "./upgrade-rehearsal-journal.ts";
import {
  BASELINE_LEDGER_SQL,
  BASELINE_LEDGER_STATEMENTS,
  runInTransaction,
} from "./upgrade-rehearsal-lab.ts";
import type { Lab } from "./upgrade-rehearsal-lab.ts";
import { EXACT } from "./upgrade-rehearsal-lists.ts";
import type { Skips } from "./upgrade-rehearsal-lists.ts";

export interface Walk {
  readonly lab: Lab;
  readonly backup1: string;
  readonly backup2: string;
}

interface Interrupted {
  readonly findings: ReadonlyArray<Finding>;
  readonly journalLeft: boolean;
}

interface Kill {
  readonly file: string;
  readonly statements: number;
  readonly ledgerName: string | undefined;
}

function statementCount(file: string): number {
  return readFileSync(file, "utf8").split("--> statement-breakpoint").length;
}

function stateOf(file: string, rerun: boolean): string {
  const rows = ledgerRows(file).map((row, index, all) =>
    rerun && index === all.length - 1 ? { id: row.id, name: row.name } : row,
  );

  return JSON.stringify([rows, schemaOf(file)]);
}

function sameState(
  before: string,
  after: string,
  what: string,
  { rerun, skips }: Readonly<{ rerun: boolean; skips: Skips }>,
): ReadonlyArray<Finding> {
  return [
    ...(stateOf(before, rerun) === stateOf(after, rerun)
      ? []
      : [{ code: "state", detail: `${what}: ledger or schema differs` }]),
    ...integrityFindings(after),
    ...counterFindings(before, after, true),
    ...contentFindings(before, after, skips).map(({ code, detail }) => ({
      code,
      detail: `${what}: ${detail}`,
    })),
  ];
}

function interrupted(
  directory: string,
  current: string,
  prefixes: Readonly<Prefixes>,
  kill: Readonly<Kill>,
  expected: string,
): Interrupted {
  const trial = join(directory, "trial.db");

  copyFileSync(current, trial);
  const { problem, journalLeft } = killedMidMigration(
    trial,
    kill.file,
    kill.statements,
    kill.ledgerName,
  );

  if (problem !== null) return { findings: [{ code: "not-killed", detail: problem }], journalLeft };

  const name = kill.file.split("/").at(-1) ?? "";
  const afterKill = sameState(
    current,
    trial,
    `${name} after SIGKILL after ${String(kill.statements)} statements`,
    { rerun: false, skips: EXACT },
  );

  appliedThrough(trial, prefixes, name);

  return {
    findings: [
      ...afterKill,
      ...sameState(expected, trial, `${name} rerun after SIGKILL`, {
        rerun: true,
        skips: identitySkips(current),
      }),
    ],
    journalLeft,
  };
}

interface Walked {
  readonly findings: ReadonlyArray<Finding>;
  readonly kills: number;
  readonly journals: number;
}

function walk(directory: string, start: string, prefixes: Prefixes, first: number): Walked {
  const current = join(directory, "current.db");
  const next = join(directory, "next.db");
  const findings: Array<Finding> = [];
  let kills = 0;
  let journals = 0;

  copyFileSync(start, current);

  for (const name of prefixes.names.slice(first)) {
    const folder = prefixes.folder(name);
    const file = join(folder, name);
    const total = statementCount(file);

    copyFileSync(current, next);
    appliedThrough(next, prefixes, name);

    for (const kill of [
      { file, statements: Math.ceil(total / 2), ledgerName: undefined },
      { file, statements: total, ledgerName: name },
    ]) {
      const result = interrupted(directory, current, prefixes, kill, next);

      findings.push(...result.findings);
      kills += 1;
      journals += result.journalLeft ? 1 : 0;
    }

    copyFileSync(next, current);
  }

  return { findings, kills, journals };
}

function ledgerSwitchKill(directory: string, backup2: string): ReadonlyArray<Finding> {
  const sql = join(directory, "baseline-ledger.sql");
  const trial = join(directory, "switch.db");
  const done = join(directory, "switched.db");

  writeFileSync(sql, BASELINE_LEDGER_STATEMENTS.join("\n--> statement-breakpoint\n"));
  copyFileSync(backup2, trial);
  copyFileSync(backup2, done);
  runInTransaction(done, BASELINE_LEDGER_SQL);
  const { problem, ledger } = killedMidMigration(trial, sql, 1);

  if (problem !== null) return [{ code: "not-killed", detail: problem }];

  const between =
    ledger.includes("0000_baseline.sql") &&
    !ledger.includes("0028_x_reader_grok_cli_removed.sql") &&
    ledger.length > 1;
  const afterKill = sameState(backup2, trial, "ledger switch after SIGKILL", {
    rerun: false,
    skips: EXACT,
  });

  runInTransaction(trial, BASELINE_LEDGER_SQL);

  return [
    ...(between
      ? []
      : [
          {
            code: "not-between",
            detail: `the kill did not land after the UPDATE and before the DELETE; the ledger then held ${ledger.length} names`,
          },
        ]),
    ...afterKill,
    ...sameState(done, trial, "ledger switch rerun", { rerun: false, skips: EXACT }),
  ];
}

export function interruptions(
  ctx: Readonly<Context>,
  { lab, backup1, backup2 }: Readonly<Walk>,
): void {
  const stepOne = walk(lab.dir, backup1, lab.pre, 7);
  const switched = join(lab.dir, "switched-start.db");

  copyFileSync(backup2, switched);
  runInTransaction(switched, BASELINE_LEDGER_SQL);
  const stepTwo = walk(lab.dir, switched, lab.candidate, 1);

  checked(
    ctx.journal,
    "SIGKILL inside step 1 rolls back, and a rerun reaches the same result",
    stepOne.findings,
    `${String(stepOne.kills)} kills (${String(stepOne.journals)} left a non-empty -journal file), each mid-file and after the last statement with its ledger row, before COMMIT; after each, state equals the file before and a rerun equals an uninterrupted run`,
  );
  checked(
    ctx.journal,
    "SIGKILL between the ledger switch statements rolls back and reruns",
    ledgerSwitchKill(lab.dir, backup2),
    "killed after the UPDATE (its effect seen inside the transaction, the DELETE not yet run) and before COMMIT; the old ledger rows stay, and a rerun equals the uninterrupted switch",
  );
  checked(
    ctx.journal,
    "SIGKILL inside step 2 rolls back, and a rerun reaches the same result",
    stepTwo.findings,
    `${String(stepTwo.kills)} kills (${String(stepTwo.journals)} left a non-empty -journal file) with the same two boundaries per file`,
  );
}
