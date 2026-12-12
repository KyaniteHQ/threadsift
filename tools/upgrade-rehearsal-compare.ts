import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import {
  LEDGER,
  NameRowSchema,
  count,
  hasTable,
  normalizedId,
  quoted,
  readOnly,
} from "./upgrade-rehearsal-checks.ts";
import type { Finding } from "./upgrade-rehearsal-checks.ts";

const REWRITTEN = {
  ai_tasks: ["inputs", "result", "context"],
  digests: ["digest"],
  highlights: ["comment_id"],
  items: ["pending_digest", "x_note"],
  jobs: ["attempt_pending", "wait_reason"],
  reddit_comments: ["id", "parent_id"],
  x_verifications: ["digest"],
};

const RENAMED = {
  reddit_comments: "thread_comments",
  reddit_threads: "threads",
};

const GENERATED = {
  database_identity: ["value"],
  log_start: ["started_at"],
};

const REMOVED = new Set(["throttles"]);

function renamed(table: string): string {
  return new Map<string, string>(Object.entries(RENAMED)).get(table) ?? table;
}

function columnsOf(sqlite: DatabaseSync, table: string): ReadonlyArray<string> {
  return sqlite
    .prepare(`SELECT name FROM pragma_table_info('${table}')`)
    .all()
    .map((row) => NameRowSchema.parse(row).name);
}

function userTables(sqlite: DatabaseSync): ReadonlyArray<string> {
  return sqlite
    .prepare(
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> '${LEDGER}' AND name NOT LIKE 'search_index%' AND sql NOT LIKE 'CREATE VIRTUAL%' ORDER BY name`,
    )
    .all()
    .map((row) => NameRowSchema.parse(row).name);
}

function rowsHash(sqlite: DatabaseSync, query: string): string {
  const hash = createHash("sha256");
  const statement = sqlite.prepare(query);
  statement.setReturnArrays(true);

  for (const row of statement.iterate()) {
    hash.update(JSON.stringify(row));
  }

  return hash.digest("hex");
}

function summaryOf(sqlite: DatabaseSync, table: string, columns: ReadonlyArray<string>): string {
  const list = columns.map((column) => quoted(column)).join(", ");

  return rowsHash(sqlite, `SELECT ${list} FROM ${quoted(table)} ORDER BY ${list}`);
}

export function rowCounts(file: string): Readonly<Record<string, number>> {
  return readOnly(file, (sqlite) =>
    Object.fromEntries(
      userTables(sqlite).map((table) => [
        table,
        count(sqlite, `SELECT count(*) AS n FROM ${quoted(table)}`),
      ]),
    ),
  );
}

export function sameRows(
  before: Readonly<Record<string, number>>,
  after: Readonly<Record<string, number>>,
): ReadonlyArray<Finding> {
  return Object.entries(before).flatMap(([table, rows]) => {
    if (REMOVED.has(table)) return [];

    const now = after[table] ?? after[renamed(table)];

    return now === rows
      ? []
      : [{ code: "row-count", detail: `${table}: ${String(rows)} before, ${String(now)} after` }];
  });
}

function listed(
  lists: Readonly<Record<string, ReadonlyArray<string>>>,
  table: string,
  column: string,
): boolean {
  return (new Map<string, ReadonlyArray<string>>(Object.entries(lists)).get(table) ?? []).includes(
    column,
  );
}

function skipped(table: string, column: string, rewritten: boolean): boolean {
  return listed(GENERATED, table, column) || (rewritten && listed(REWRITTEN, table, column));
}

export function contentFindings(
  before: string,
  after: string,
  rewritten: boolean,
): ReadonlyArray<Finding> {
  return readOnly(before, (was) =>
    readOnly(after, (now) => {
      const present = new Set(userTables(now));

      return userTables(was)
        .filter((table) => !REMOVED.has(table))
        .flatMap((table) => {
          const target = present.has(table) ? table : renamed(table);
          const kept = columnsOf(now, target);
          const columns = columnsOf(was, table).filter(
            (column) => kept.includes(column) && !skipped(table, column, rewritten),
          );

          return summaryOf(was, table, columns) === summaryOf(now, target, columns)
            ? []
            : [
                {
                  code: "content",
                  detail: `${table} changed in a column the migrations leave alone`,
                },
              ];
        });
    }),
  );
}

export function normalizedIdFindings(before: string, after: string): ReadonlyArray<Finding> {
  const expected = readOnly(before, (sqlite) =>
    rowsHash(
      sqlite,
      `SELECT item_id, generation, position, ${normalizedId("id")} FROM reddit_comments ORDER BY 1, 2, 3`,
    ),
  );
  const found = readOnly(after, (sqlite) =>
    rowsHash(
      sqlite,
      "SELECT item_id, generation, position, id FROM thread_comments ORDER BY 1, 2, 3",
    ),
  );

  return expected === found
    ? []
    : [{ code: "comment-ids", detail: "thread comment ids are not the normalized ids" }];
}

export function threadFindings(file: string): ReadonlyArray<Finding> {
  return readOnly(file, (sqlite) => {
    const prefixed = hasTable(sqlite, "thread_comments")
      ? count(
          sqlite,
          "SELECT count(*) AS n FROM thread_comments WHERE id GLOB '[tT]1_[A-Za-z0-9]*'",
        )
      : -1;
    const highlights = count(
      sqlite,
      "SELECT count(*) AS n FROM highlights WHERE comment_id GLOB '[tT]1_[A-Za-z0-9]*'",
    );
    const kept = count(
      sqlite,
      "SELECT count(*) AS n FROM digests, json_each(digests.digest, '$.keptComments') WHERE value GLOB '[tT]1_[A-Za-z0-9]*'",
    );

    return [
      ...(prefixed === 0
        ? []
        : [{ code: "comment-ids", detail: `${String(prefixed)} thread comments keep a t1_ id` }]),
      ...(highlights === 0
        ? []
        : [{ code: "highlight-ids", detail: `${String(highlights)} highlights keep a t1_ id` }]),
      ...(kept === 0
        ? []
        : [{ code: "kept-ids", detail: `${String(kept)} digests keep a t1_ id` }]),
    ];
  });
}

export function readToEndFindings(file: string): ReadonlyArray<Finding> {
  return readOnly(file, (sqlite) => {
    const wrong = count(
      sqlite,
      "SELECT count(*) AS n FROM items WHERE read_to_end <> (reading_progress IS 100)",
    );

    return wrong === 0
      ? []
      : [{ code: "read-to-end", detail: `${String(wrong)} items disagree with their progress` }];
  });
}

export function ownerFindings(file: string): ReadonlyArray<Finding> {
  return readOnly(file, (sqlite) => {
    const owners = count(sqlite, "SELECT count(*) AS n FROM owner WHERE key_digest IS NULL");

    return owners === 1
      ? []
      : [{ code: "owner", detail: "the owner row is missing or already holds a key" }];
  });
}
