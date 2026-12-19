import { join } from "node:path";

import { copyOfState, plain } from "./upgrade-rehearsal-bench.ts";
import type { Bench } from "./upgrade-rehearsal-bench.ts";
import {
  integrityFindings,
  ledgerOf,
  ledgerRows,
  schemaBuiltFrom,
  schemaOf,
  sqlFiles,
} from "./upgrade-rehearsal-checks.ts";
import type { Finding } from "./upgrade-rehearsal-checks.ts";
import { contentFindings, counterFindings, identityOf } from "./upgrade-rehearsal-compare.ts";
import { checked, noted } from "./upgrade-rehearsal-journal.ts";
import { RERUN_GENERATED } from "./upgrade-rehearsal-lists.ts";
import { sameText, wrong } from "./upgrade-rehearsal-prelude.ts";
import { killedAfterFiles, wrangler } from "./upgrade-rehearsal-wrangler.ts";

const KILL_POINTS = [3, 12];

function sameIdentity(killed: string, done: string): ReadonlyArray<Finding> {
  const kept = identityOf(killed);

  return kept === null
    ? []
    : sameText(kept, identityOf(done) ?? "", "database identity changed in the rerun");
}

function afterKillFindings(
  bench: Readonly<Bench>,
  killed: string,
  size: number,
): ReadonlyArray<Finding> {
  const ledger = ledgerOf(killed);
  const last = ledger.at(-1) ?? "";
  const start = sqlFiles(bench.lab.oldFolder).length;

  return [
    ...(ledger.length > start && ledger.length < bench.names.length
      ? []
      : wrong(
          "not-intermediate",
          `the ledger held ${String(ledger.length)} names after the kill; it must be above ${String(start)} and below ${String(bench.names.length)}`,
        )),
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
  const afterKill = afterKillFindings(bench, killed, size);

  noted(
    bench.ctx.journal,
    `d1: kill after ${String(size)} files`,
    `${kill.detail}; the ledger held ${String(ledgerOf(killed).length)} of ${String(bench.names.length)} names when read`,
  );
  const rerun = wrangler(trial, bench.configs.pre, ["migrations", "apply", "DB"]);
  const done = plain(trial, "rerun.db");

  return [
    ...afterKill,
    ...(rerun.status === 0
      ? []
      : wrong("rerun", `the rerun exited ${String(rerun.status)}: ${rerun.output.slice(-200)}`)),
    ...sameText(ledgerOf(done).join(), ledgerOf(expected).join(), "ledger after the rerun"),
    ...sameText(
      JSON.stringify(ledgerRows(done).slice(0, ledgerOf(killed).length)),
      JSON.stringify(ledgerRows(killed)),
      "ledger rows that survived the kill changed in the rerun",
    ),
    ...counterFindings(expected, done, true),
    ...sameText(schemaOf(done), schemaOf(expected), "schema after the rerun"),
    ...contentFindings(expected, done, RERUN_GENERATED),
    ...sameIdentity(killed, done),
  ];
}

export async function killedInStepOne(bench: Readonly<Bench>, afterOne: string): Promise<void> {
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
