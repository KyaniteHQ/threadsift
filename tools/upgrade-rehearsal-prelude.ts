import { copyFileSync } from "node:fs";
import { join } from "node:path";

import { appliedThrough } from "./upgrade-rehearsal-apply.ts";
import type { Applied, Prefixes } from "./upgrade-rehearsal-apply.ts";
import {
  fileDigest,
  integrityFindings,
  ledgerRows,
  preflight,
  schemaOf,
  sqlFiles,
} from "./upgrade-rehearsal-checks.ts";
import type { Finding } from "./upgrade-rehearsal-checks.ts";
import {
  contentFindings,
  counterFindings,
  rowCounts,
  sameRows,
} from "./upgrade-rehearsal-compare.ts";
import { checked, refused } from "./upgrade-rehearsal-journal.ts";
import type { Context } from "./upgrade-rehearsal-journal.ts";
import { backedUp, onCopy, runInTransaction, runSql } from "./upgrade-rehearsal-lab.ts";
import type { Lab } from "./upgrade-rehearsal-lab.ts";
import { EXACT } from "./upgrade-rehearsal-lists.ts";
import {
  createToken,
  itemView,
  setUpOwner,
  signIn,
  startRuntime,
} from "./upgrade-rehearsal-runtime.ts";
import {
  COLLISION_SQL,
  HOLDING_RESTORE_SQL,
  OPEN_RESTORE_SQL,
  SEED_DEFAULTS,
  seedSql,
} from "./upgrade-rehearsal-seed.ts";

export const PASSWORD = "rehearsal-owner-password-0001";

export interface Seeded {
  readonly view: string;
  readonly token: string;
}

export const wrong = (code: string, detail: string): ReadonlyArray<Finding> => [{ code, detail }];

export function sameText(left: string, right: string, what: string): ReadonlyArray<Finding> {
  return left === right ? [] : wrong("differs", what);
}

export function applyFrom(file: string, prefixes: Prefixes, from: number): ReadonlyArray<Applied> {
  return prefixes.names.slice(from).map((name) => appliedThrough(file, prefixes, name));
}

async function ownerAndToken(ctx: Readonly<Context>, lab: Readonly<Lab>): Promise<string> {
  const first = await startRuntime(ctx.archives.old, lab.data);

  try {
    return await createToken(first, await setUpOwner(first, PASSWORD));
  } finally {
    await first.stop("SIGTERM");
  }
}

export async function seedOldInstance(ctx: Readonly<Context>, lab: Readonly<Lab>): Promise<Seeded> {
  const token = await ownerAndToken(ctx, lab);

  runInTransaction(lab.db, seedSql({ ...SEED_DEFAULTS, items: ctx.items }));
  const view = await onCopy(ctx, ctx.archives.old, lab.db, async (runtime) =>
    itemView(runtime, { cookie: await signIn(runtime, PASSWORD) }),
  );
  const viaToken = await onCopy(ctx, ctx.archives.old, lab.db, (runtime) =>
    itemView(runtime, { token }),
  );

  checked(
    ctx.journal,
    "release 85dc4a1d serves the seeded library",
    [
      ...sameText(view, viaToken, "owner and token views differ"),
      ...(view.startsWith(`${String(ctx.items)} Items`)
        ? []
        : wrong(
            "count",
            `the list holds "${view.slice(0, 40)}", expected ${String(ctx.items)} Items`,
          )),
    ],
    `${String(ctx.items)} synthetic Items read through every page; the owner password and a token give the same ordered list`,
  );

  return { view, token };
}

function damaged(lab: Readonly<Lab>, sql: string): string {
  const copy = join(lab.dir, "damaged.db");

  copyFileSync(lab.db, copy);
  runSql(copy, sql);

  return copy;
}

export function preflightScenarios(ctx: Readonly<Context>, lab: Readonly<Lab>): void {
  const expected = { ledger: sqlFiles(lab.oldFolder), schema: lab.oldSchema };

  checked(
    ctx.journal,
    "preflight accepts the release database",
    preflight(lab.db, expected),
    "ledger, schema, integrity, unfinished work, comment ids and free space",
  );

  const scenarios = [
    ["comment ids that collide after normalization", "comment-id-collision", COLLISION_SQL],
    ["an unfinished Restore", "open-restore", OPEN_RESTORE_SQL],
    ["a failed Restore that still holds the library", "open-restore", HOLDING_RESTORE_SQL],
    [
      "a ledger name no file has",
      "ledger",
      "INSERT INTO d1_migrations (name) VALUES ('0099_x.sql');",
    ],
    ["a schema that drifted", "schema-drift", "CREATE TABLE drifted (id integer);"],
  ] as const;

  for (const [name, code, sql] of scenarios) {
    const copy = damaged(lab, sql);
    const digest = fileDigest(copy);

    refused(ctx.journal, `preflight refuses ${name}`, preflight(copy, expected), code);
    checked(
      ctx.journal,
      `preflight writes nothing for ${name}`,
      sameText(digest, fileDigest(copy), "the file changed"),
      "file digest equal before and after",
    );
  }
}

export function unchangedFindings(
  before: string,
  after: string,
  { timestamps = true }: Readonly<{ timestamps?: boolean }> = {},
): ReadonlyArray<Finding> {
  const rows = (file: string) =>
    JSON.stringify(
      ledgerRows(file).map((row) => (timestamps ? row : { id: row.id, name: row.name })),
    );

  return [
    ...contentFindings(before, after, EXACT),
    ...counterFindings(before, after, true),
    ...sameText(rows(before), rows(after), "ledger rows differ"),
    ...sameText(schemaOf(before), schemaOf(after), "schema differs"),
  ];
}

export function recoveryPoint(ctx: Readonly<Context>, lab: Readonly<Lab>, name: string): string {
  const target = join(lab.dir, `${name}.backup.db`);
  const started = performance.now();

  backedUp(lab.db, target);
  const elapsed = performance.now() - started;

  checked(
    ctx.journal,
    `recovery point ${name} matches its source`,
    [
      ...integrityFindings(target),
      ...sameRows(rowCounts(lab.db), rowCounts(target)),
      ...unchangedFindings(lab.db, target),
    ],
    `VACUUM INTO in ${elapsed.toFixed(1)} ms; every table, identity value, counter, ledger row (id, name, applied_at) and the schema equal; taken without the application Export`,
  );

  return target;
}

export function collisionForcedThrough(ctx: Readonly<Context>, lab: Readonly<Lab>): void {
  const snapshot = damaged(lab, COLLISION_SQL);
  const failing = join(lab.dir, "collision-forced.db");
  let failure = "";

  appliedThrough(snapshot, lab.pre, "0012_guards_refusals.sql");
  copyFileSync(snapshot, failing);

  try {
    applyFrom(failing, lab.pre, 13);
  } catch (error) {
    failure = error instanceof Error ? error.message : "";
  }

  checked(
    ctx.journal,
    "an unchecked collision stops at 0013 and rolls back",
    [
      ...(failure.includes("0013_thread_tables.sql") && failure.includes("UNIQUE")
        ? []
        : wrong("no-failure", `got "${failure}"`)),
      ...sameRows(rowCounts(snapshot), rowCounts(failing)),
      ...unchangedFindings(snapshot, failing),
    ],
    `files 0007 to 0012 applied to the damaged copy first; 0013 then failed with: ${failure.slice(0, 80)}; the copy equals the state after 0012 in every table, counter, ledger row and the schema`,
  );
}
