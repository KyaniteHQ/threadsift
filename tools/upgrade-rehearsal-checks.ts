import { createHash } from "node:crypto";
import { readFileSync, readdirSync, statSync, statfsSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";

import { z } from "zod";

export const LEDGER = "d1_migrations";

const SCHEMA_QUERY =
  "SELECT type, name, tbl_name, sql FROM sqlite_master WHERE substr(name, 1, 7) <> 'sqlite_' AND substr(name, 1, 4) <> '_cf_' AND name <> 'd1_migrations' ORDER BY 1, 2";

export function normalizedId(column: string): string {
  return `CASE WHEN ${column} GLOB '[tT]1_[A-Za-z0-9]*' AND substr(${column}, 4) NOT GLOB '*[^A-Za-z0-9]*' AND length(${column}) <= 32 THEN substr(${column}, 4) ELSE ${column} END`;
}

export const NameRowSchema = z.object({ name: z.string() });

const CountRowSchema = z.object({ n: z.number() });

const CheckRowSchema = z.object({ integrity_check: z.string() });

export interface Finding {
  readonly code: string;
  readonly detail: string;
}

export interface Expectation {
  readonly ledger: ReadonlyArray<string>;
  readonly schema: string;
}

export function readOnly<Result>(file: string, work: (sqlite: DatabaseSync) => Result): Result {
  const sqlite = new DatabaseSync(file, { readOnly: true });

  try {
    return work(sqlite);
  } finally {
    sqlite.close();
  }
}

export function count(sqlite: DatabaseSync, query: string): number {
  return CountRowSchema.parse(sqlite.prepare(query).get()).n;
}

export function quoted(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

export function sqlFiles(directory: string): ReadonlyArray<string> {
  return readdirSync(directory)
    .filter((name) => name.endsWith(".sql"))
    .toSorted();
}

export function ledgerOf(file: string): ReadonlyArray<string> {
  return readOnly(file, (sqlite) =>
    sqlite
      .prepare(`SELECT name FROM ${LEDGER} ORDER BY name`)
      .all()
      .map((row) => NameRowSchema.parse(row).name),
  );
}

const LedgerRowSchema = z.object({ id: z.number(), name: z.string(), applied_at: z.string() });

export function ledgerRows(file: string): ReadonlyArray<z.infer<typeof LedgerRowSchema>> {
  return readOnly(file, (sqlite) =>
    sqlite
      .prepare(`SELECT id, name, applied_at FROM ${LEDGER} ORDER BY id`)
      .all()
      .map((row) => LedgerRowSchema.parse(row)),
  );
}

function schemaText(sqlite: DatabaseSync): string {
  return JSON.stringify(sqlite.prepare(SCHEMA_QUERY).all());
}

export function schemaOf(file: string): string {
  return readOnly(file, schemaText);
}

export function schemaBuiltFrom(directory: string): string {
  const sqlite = new DatabaseSync(":memory:");

  try {
    for (const name of sqlFiles(directory)) {
      sqlite.exec(readFileSync(join(directory, name), "utf8"));
    }

    return schemaText(sqlite);
  } finally {
    sqlite.close();
  }
}

export function integrityFindings(file: string): ReadonlyArray<Finding> {
  return readOnly(file, (sqlite) => {
    const integrity = sqlite
      .prepare("PRAGMA integrity_check")
      .all()
      .map((row) => CheckRowSchema.parse(row).integrity_check);
    const dangling = sqlite.prepare("PRAGMA foreign_key_check").all().length;

    return [
      ...(integrity.join() === "ok"
        ? []
        : [{ code: "integrity", detail: integrity.slice(0, 3).join("; ") }]),
      ...(dangling === 0
        ? []
        : [{ code: "foreign-keys", detail: `${String(dangling)} dangling references` }]),
    ];
  });
}

export function hasTable(sqlite: DatabaseSync, table: string): boolean {
  return (
    count(
      sqlite,
      `SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name = '${table}'`,
    ) > 0
  );
}

function collisions(sqlite: DatabaseSync): ReadonlyArray<Finding> {
  if (!hasTable(sqlite, "reddit_comments")) return [];

  return sqlite
    .prepare(
      `SELECT item_id, generation, ${normalizedId("id")} AS normalized, count(*) AS n FROM reddit_comments GROUP BY 1, 2, 3 HAVING count(*) > 1`,
    )
    .all()
    .map((row) => ({
      code: "comment-id-collision",
      detail: `item ${String(row["item_id"])} generation ${String(row["generation"])} id ${String(row["normalized"])} held by ${String(row["n"])} comments`,
    }));
}

function unfinished(sqlite: DatabaseSync): ReadonlyArray<Finding> {
  const open = count(
    sqlite,
    "SELECT count(*) AS n FROM restores WHERE state IN ('uploading', 'running') OR (state = 'failed' AND failure = 'gave-up') OR (id = (SELECT max(id) FROM restores) AND state = 'failed' AND restored <> '{}')",
  );
  const exporting = count(
    sqlite,
    "SELECT count(*) AS n FROM exports WHERE state IN ('running', 'removing')",
  );
  const claimed = count(
    sqlite,
    `SELECT count(*) AS n FROM jobs WHERE state = 'running' AND claim_expires > ${String(Date.now())}`,
  );

  return [
    ...(open === 0
      ? []
      : [{ code: "open-restore", detail: `${String(open)} restores not finished` }]),
    ...(exporting === 0
      ? []
      : [{ code: "open-export", detail: `${String(exporting)} exports in progress` }]),
    ...(claimed === 0
      ? []
      : [{ code: "active-claim", detail: `${String(claimed)} jobs hold a live claim` }]),
  ];
}

export function preflight(file: string, expected: Expectation): ReadonlyArray<Finding> {
  const ledger = ledgerOf(file);
  const size = statSync(file).size;
  const free = statfsSync(file).bavail * statfsSync(file).bsize;

  return [
    ...(ledger.join() === expected.ledger.join()
      ? []
      : [
          {
            code: "ledger",
            detail: `ledger holds ${String(ledger.length)} names, expected ${String(expected.ledger.length)}`,
          },
        ]),
    ...(schemaOf(file) === expected.schema
      ? []
      : [{ code: "schema-drift", detail: "schema differs from the migrations" }]),
    ...integrityFindings(file),
    ...readOnly(file, (sqlite) => [...unfinished(sqlite), ...collisions(sqlite)]),
    ...(free > size * 3
      ? []
      : [
          {
            code: "free-space",
            detail: `${String(free)} bytes free for a ${String(size)} byte database`,
          },
        ]),
  ];
}

export function fileDigest(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}
