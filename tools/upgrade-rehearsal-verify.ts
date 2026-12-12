import { integrityFindings, ledgerOf, schemaOf } from "./upgrade-rehearsal-checks.ts";
import {
  contentFindings,
  normalizedIdFindings,
  ownerFindings,
  readToEndFindings,
  rowCounts,
  sameRows,
  threadFindings,
} from "./upgrade-rehearsal-compare.ts";
import { checked } from "./upgrade-rehearsal-journal.ts";
import type { Context } from "./upgrade-rehearsal-journal.ts";
import type { Lab } from "./upgrade-rehearsal-lab.ts";
import { sameText } from "./upgrade-rehearsal-prelude.ts";

export function stepOneChecks(
  ctx: Readonly<Context>,
  target: string,
  lab: Readonly<Lab>,
  files: { readonly now: string; readonly before: string },
): void {
  checked(
    ctx.journal,
    `${target}: step 1 leaves the schema, ledger and library as the 29 files define them`,
    [
      ...sameText(ledgerOf(files.now).join(), lab.pre.names.join(), "ledger"),
      ...sameText(schemaOf(files.now), lab.preSchema, "schema of the 29 files"),
      ...sameText(schemaOf(files.now), lab.baselineSchema, "schema of the baseline"),
      ...integrityFindings(files.now),
      ...threadFindings(files.now),
      ...ownerFindings(files.now),
      ...sameRows(rowCounts(files.before), rowCounts(files.now)),
      ...contentFindings(files.before, files.now, true),
      ...normalizedIdFindings(files.before, files.now),
    ],
    "29 ledger names, schema equal to the baseline, ids normalized, owner needs a key, row counts and untouched columns equal to the recovery point",
  );
}

export function switchChecks(
  ctx: Readonly<Context>,
  target: string,
  lab: Readonly<Lab>,
  files: { readonly now: string; readonly before: string },
): void {
  checked(
    ctx.journal,
    `${target}: the ledger switch leaves one baseline row and the library`,
    [
      ...sameText(ledgerOf(files.now).join(), "0000_baseline.sql", "ledger"),
      ...sameText(schemaOf(files.now), lab.baselineSchema, "schema"),
      ...sameRows(rowCounts(files.before), rowCounts(files.now)),
      ...contentFindings(files.before, files.now, false),
      ...integrityFindings(files.now),
    ],
    "ledger is 0000_baseline.sql only, every table row-for-row equal",
  );
}

export function stepTwoChecks(
  ctx: Readonly<Context>,
  target: string,
  lab: Readonly<Lab>,
  files: { readonly now: string; readonly before: string },
): void {
  checked(
    ctx.journal,
    `${target}: step 2 adds 0001 to 0003 and backfills read_to_end`,
    [
      ...sameText(ledgerOf(files.now).join(), lab.candidate.names.join(), "ledger"),
      ...sameText(schemaOf(files.now), lab.finalSchema, "schema"),
      ...integrityFindings(files.now),
      ...readToEndFindings(files.now),
      ...sameRows(rowCounts(files.before), rowCounts(files.now)),
      ...contentFindings(files.before, files.now, true),
    ],
    "ledger holds the candidate's 4 files, read_to_end equals reading_progress = 100, no table lost a row",
  );
}
