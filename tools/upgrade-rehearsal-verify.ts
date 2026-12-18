import { integrityFindings, ledgerOf, ledgerRows, schemaOf } from "./upgrade-rehearsal-checks.ts";
import type { Finding } from "./upgrade-rehearsal-checks.ts";
import {
  contentFindings,
  counterFindings,
  ownerFindings,
  readToEndFindings,
  rowCounts,
  sameRows,
  searchFindings,
  threadFindings,
} from "./upgrade-rehearsal-compare.ts";
import { checked } from "./upgrade-rehearsal-journal.ts";
import type { Context } from "./upgrade-rehearsal-journal.ts";
import type { Lab } from "./upgrade-rehearsal-lab.ts";
import {
  EXACT,
  STEP_ONE_DROPS,
  STEP_ONE_REWRITES,
  STEP_TWO_DROPS,
  STEP_TWO_REWRITES,
  STEP_TWO_ROWS,
} from "./upgrade-rehearsal-lists.ts";
import { sameText } from "./upgrade-rehearsal-prelude.ts";
import { digestFindings, referenceFindings } from "./upgrade-rehearsal-references.ts";

interface Files {
  readonly now: string;
  readonly before: string;
}

function baselineRowFindings(files: Files, total: number): ReadonlyArray<Finding> {
  const kept = ledgerRows(files.before).find(
    (row) => row.name === "0028_x_reader_grok_cli_removed.sql",
  );
  const [row] = ledgerRows(files.now);

  return kept !== undefined &&
    row !== undefined &&
    ledgerRows(files.now).length === total &&
    row.name === "0000_baseline.sql" &&
    row.id === kept.id &&
    row.applied_at === kept.applied_at
    ? []
    : [
        {
          code: "ledger-row",
          detail: `the first ledger row is not the 0028 row renamed with its id and applied_at, or the ledger does not hold ${String(total)} rows`,
        },
      ];
}

export function stepOneChecks(
  ctx: Readonly<Context>,
  target: string,
  lab: Readonly<Lab>,
  files: Files,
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
      ...contentFindings(files.before, files.now, STEP_ONE_REWRITES, STEP_ONE_DROPS),
      ...counterFindings(files.before, files.now, false),
      ...referenceFindings(files.before, files.now),
    ],
    "29 ledger names, schema equal to the baseline, comment ids, parents, Highlight and Kept references normalized by Item, owner needs a key, row counts and untouched columns equal to the recovery point",
  );
}

export function switchChecks(
  ctx: Readonly<Context>,
  target: string,
  lab: Readonly<Lab>,
  files: Files,
): void {
  checked(
    ctx.journal,
    `${target}: the ledger switch leaves one baseline row and the library`,
    [
      ...sameText(ledgerOf(files.now).join(), "0000_baseline.sql", "ledger"),
      ...baselineRowFindings(files, 1),
      ...sameText(schemaOf(files.now), lab.baselineSchema, "schema"),
      ...sameRows(rowCounts(files.before), rowCounts(files.now)),
      ...contentFindings(files.before, files.now, EXACT),
      ...counterFindings(files.before, files.now, true),
      ...integrityFindings(files.now),
    ],
    "one row, the 0028 row renamed with its id and applied_at; every table, identity value and counter equal",
  );
}

export function stepTwoChecks(
  ctx: Readonly<Context>,
  target: string,
  lab: Readonly<Lab>,
  files: Files,
): void {
  checked(
    ctx.journal,
    `${target}: step 2 adds the candidate's files, backfills read_to_end and leaves the search parts pending`,
    [
      ...sameText(ledgerOf(files.now).join(), lab.candidate.names.join(), "ledger"),
      ...baselineRowFindings(files, lab.candidate.names.length),
      ...sameText(schemaOf(files.now), lab.finalSchema, "schema"),
      ...integrityFindings(files.now),
      ...readToEndFindings(files.now),
      ...searchFindings(files.now),
      ...sameRows(rowCounts(files.before), rowCounts(files.now), STEP_TWO_ROWS),
      ...contentFindings(files.before, files.now, STEP_TWO_REWRITES, STEP_TWO_DROPS, STEP_TWO_ROWS),
      ...counterFindings(files.before, files.now, true),
      ...digestFindings(files.before, files.now),
    ],
    "ledger holds the candidate's files, baseline row unchanged, read_to_end equals reading_progress = 100, every search part still has no folded text, search_index still holds every part and search_words holds none; outside the lists of step 2, every existing column, row count, identity value and counter equal; a table that a file deletes rows from holds exactly the rows its condition keeps; each Digest's id, Summary, Key points and comment count equal its AI task id and stored JSON, and each Digest sent with a Paste equals its stored JSON",
  );
}
