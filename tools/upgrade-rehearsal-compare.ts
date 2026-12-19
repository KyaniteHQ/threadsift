import { createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import {
  LEDGER,
  NameRowSchema,
  count,
  hasTable,
  quoted,
  readOnly,
} from "./upgrade-rehearsal-checks.ts";
import type { Finding } from "./upgrade-rehearsal-checks.ts";
import { EXACT, RERUN_GENERATED, SAME_ROWS } from "./upgrade-rehearsal-lists.ts";
import type { RowChanges, Skips } from "./upgrade-rehearsal-lists.ts";

export function identityOf(file: string): string | null {
  return readOnly(file, (sqlite) =>
    hasTable(sqlite, "database_identity")
      ? (sqlite
          .prepare("SELECT value FROM database_identity LIMIT 1")
          .all()
          .map((row) => String(row["value"]))
          .at(0) ?? null)
      : null,
  );
}

export function identitySkips(file: string): Skips {
  return identityOf(file) === null ? RERUN_GENERATED : EXACT;
}

const RENAMED = {
  reddit_comments: "thread_comments",
  reddit_threads: "threads",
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
      `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '_cf_%' AND name <> '${LEDGER}' AND name NOT LIKE 'search_index%' AND name NOT LIKE 'search_words%' AND sql NOT LIKE 'CREATE VIRTUAL%' ORDER BY name`,
    )
    .all()
    .map((row) => NameRowSchema.parse(row).name);
}

export function rowsHash(sqlite: DatabaseSync, query: string): string {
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

function rowsOf(
  sqlite: DatabaseSync,
  table: string,
  columns: ReadonlyArray<string>,
): ReadonlyArray<string> {
  const list = columns.map((column) => quoted(column)).join(", ");
  const statement = sqlite.prepare(`SELECT ${list} FROM ${quoted(table)}`);

  statement.setReturnArrays(true);

  return statement.all().map((row) => JSON.stringify(row));
}

function holdsAll(whole: ReadonlyArray<string>, part: ReadonlyArray<string>): boolean {
  const held = new Set(whole);

  return part.every((row) => held.has(row));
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
  { fewer, more }: RowChanges = SAME_ROWS,
): ReadonlyArray<Finding> {
  return Object.entries(before).flatMap(([table, rows]) => {
    if (REMOVED.has(table)) return [];

    const now = after[table] ?? after[renamed(table)];
    const allowed =
      now === rows ||
      (now !== undefined && now < rows && fewer.includes(table)) ||
      (now !== undefined && now > rows && more.includes(table));

    return allowed
      ? []
      : [{ code: "row-count", detail: `${table}: ${String(rows)} before, ${String(now)} after` }];
  });
}

function tableFindings(
  was: DatabaseSync,
  now: DatabaseSync,
  table: string,
  target: string,
  { skips, dropped, rows }: Readonly<{ skips: Skips; dropped: Skips; rows: RowChanges }>,
): ReadonlyArray<Finding> {
  const kept = columnsOf(now, target);
  const original = columnsOf(was, table);
  const columns = original.filter(
    (column) => kept.includes(column) && !skips.includes(`${table}.${column}`),
  );
  const found: Array<Finding> = [];

  for (const column of original) {
    if (!kept.includes(column) && !dropped.includes(`${table}.${column}`)) {
      found.push({
        code: "column-lost",
        detail: `${table}.${column} is gone, and the files of this chain do not drop it`,
      });
    }
  }

  const same = (): boolean => {
    if (rows.fewer.includes(table)) {
      return holdsAll(rowsOf(was, table, columns), rowsOf(now, target, columns));
    }

    if (rows.more.includes(table)) {
      return holdsAll(rowsOf(now, target, columns), rowsOf(was, table, columns));
    }

    return summaryOf(was, table, columns) === summaryOf(now, target, columns);
  };

  if (!same()) {
    found.push({
      code: "content",
      detail: `${table} changed in a column the migrations leave alone`,
    });
  }

  return found;
}

export function contentFindings(
  before: string,
  after: string,
  skips: Skips,
  dropped: Skips = EXACT,
  rows: RowChanges = SAME_ROWS,
): ReadonlyArray<Finding> {
  return readOnly(before, (was) =>
    readOnly(after, (now) => {
      const present = new Set(userTables(now));

      return userTables(was)
        .filter((table) => !REMOVED.has(table))
        .flatMap((table) =>
          tableFindings(was, now, table, present.has(table) ? table : renamed(table), {
            skips,
            dropped,
            rows,
          }),
        );
    }),
  );
}

function sequences(sqlite: DatabaseSync): ReadonlyMap<string, number> {
  return new Map(
    sqlite
      .prepare("SELECT name, seq FROM sqlite_sequence ORDER BY name")
      .all()
      .map((row) => [String(row["name"]), Number(row["seq"])]),
  );
}

export function counterFindings(
  before: string,
  after: string,
  exact: boolean,
): ReadonlyArray<Finding> {
  const was = readOnly(before, sequences);
  const now = readOnly(after, sequences);

  return [...was].flatMap(([table, seq]) => {
    if (REMOVED.has(table) || table === LEDGER) return [];

    const later = now.get(table) ?? now.get(renamed(table));
    const ok = exact ? later === seq : later !== undefined && later >= seq;

    return ok
      ? []
      : [{ code: "counter", detail: `${table} counter was ${String(seq)}, is ${String(later)}` }];
  });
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

export function searchFindings(file: string): ReadonlyArray<Finding> {
  return readOnly(file, (sqlite) => {
    const parts = count(sqlite, "SELECT count(*) AS n FROM search_parts");
    const pending = count(sqlite, "SELECT count(*) AS n FROM search_parts WHERE folded IS NULL");
    const previous = count(sqlite, "SELECT count(*) AS n FROM search_index_docsize");
    const words = count(sqlite, "SELECT count(*) AS n FROM search_words_docsize");

    return parts > 0 && pending === parts && previous === parts && words === 0
      ? []
      : [
          {
            code: "search-pending",
            detail: `${String(pending)} of ${String(parts)} search parts are pending, the previous index holds ${String(previous)} documents and the new one ${String(words)}`,
          },
        ];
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
