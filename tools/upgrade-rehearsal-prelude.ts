import { copyFileSync } from "node:fs";
import { join } from "node:path";

import { appliedThrough } from "./upgrade-rehearsal-apply.ts";
import type { Applied, Prefixes } from "./upgrade-rehearsal-apply.ts";
import {
  fileDigest,
  integrityFindings,
  ledgerOf,
  preflight,
  sqlFiles,
} from "./upgrade-rehearsal-checks.ts";
import type { Finding } from "./upgrade-rehearsal-checks.ts";
import { contentFindings, rowCounts, sameRows } from "./upgrade-rehearsal-compare.ts";
import { checked, refused } from "./upgrade-rehearsal-journal.ts";
import type { Context } from "./upgrade-rehearsal-journal.ts";
import { backedUp, onCopy, runInTransaction, runSql } from "./upgrade-rehearsal-lab.ts";
import type { Lab } from "./upgrade-rehearsal-lab.ts";
import {
  createToken,
  itemView,
  setUpOwner,
  signIn,
  startRuntime,
} from "./upgrade-rehearsal-runtime.ts";
import {
  COLLISION_SQL,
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
  return prefixes.names
    .slice(from)
    .map((name) => appliedThrough(file, prefixes.folder(name), name));
}

export async function seedOldInstance(ctx: Readonly<Context>, lab: Readonly<Lab>): Promise<Seeded> {
  const first = await startRuntime(ctx.archives.old, lab.data);
  const token = await createToken(first, await setUpOwner(first, PASSWORD));

  await first.stop("SIGTERM");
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
    sameText(view, viaToken, "owner and token views differ"),
    `${String(ctx.items)} synthetic Items; the owner password and a token both read the list`,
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
      ...contentFindings(lab.db, target, false),
      ...sameText(ledgerOf(lab.db).join(), ledgerOf(target).join(), "ledger differs"),
    ],
    `VACUUM INTO in ${elapsed.toFixed(1)} ms, every table row-for-row equal, taken without the application Export`,
  );

  return target;
}

export function collisionForcedThrough(ctx: Readonly<Context>, lab: Readonly<Lab>): void {
  const copy = damaged(lab, COLLISION_SQL);
  const before = rowCounts(copy);
  let failure = "";

  try {
    applyFrom(copy, lab.pre, 7);
  } catch (error) {
    failure = error instanceof Error ? error.message : "";
  }

  checked(
    ctx.journal,
    "an unchecked collision stops at 0013 and rolls back",
    [
      ...(failure.includes("UNIQUE") ? [] : wrong("no-failure", `got "${failure}"`)),
      ...sameRows(before, rowCounts(copy)),
      ...(ledgerOf(copy).at(-1) === "0012_guards_refusals.sql"
        ? []
        : wrong("ledger", "not at 0012")),
    ],
    `failed with: ${failure.slice(0, 80)}`,
  );
}
