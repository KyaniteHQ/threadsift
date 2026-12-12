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

export type Skips = ReadonlyArray<string>;

export const STEP_ONE_REWRITES: Skips = [
  "ai_tasks.inputs",
  "ai_tasks.result",
  "ai_tasks.context",
  "digests.digest",
  "highlights.comment_id",
  "items.pending_digest",
  "items.x_note",
  "jobs.attempt_pending",
  "jobs.wait_reason",
  "reddit_comments.id",
  "reddit_comments.parent_id",
  "x_verifications.digest",
];

export const RERUN_GENERATED: Skips = ["database_identity.value"];

export const EXACT: Skips = [];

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

export function contentFindings(
  before: string,
  after: string,
  skips: Skips,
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
            (column) => kept.includes(column) && !skips.includes(`${table}.${column}`),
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

const REFERENCES = [
  {
    name: "thread comment ids and parents",
    changed: "SELECT count(*) AS n FROM reddit_comments WHERE id GLOB '[tT]1_*'",
    was: `SELECT item_id, generation, position, ${normalizedId("id")}, ${normalizedId("parent_id")} FROM reddit_comments ORDER BY 1, 2, 3`,
    now: "SELECT item_id, generation, position, id, parent_id FROM thread_comments ORDER BY 1, 2, 3",
  },
  {
    name: "Highlight comment ids",
    changed: "SELECT count(*) AS n FROM highlights WHERE comment_id GLOB '[tT]1_*'",
    was: `SELECT id, item_id, ${normalizedId("comment_id")} FROM highlights ORDER BY id`,
    now: "SELECT id, item_id, comment_id FROM highlights ORDER BY id",
  },
  {
    name: "Kept comment ids of Digests",
    changed:
      "SELECT count(*) AS n FROM digests, json_each(digests.digest, '$.keptComments') WHERE value GLOB '[tT]1_*'",
    was: `SELECT item_id, (SELECT json_group_array(${normalizedId("value")}) FROM json_each(digests.digest, '$.keptComments')) FROM digests ORDER BY item_id`,
    now: "SELECT item_id, (SELECT json_group_array(value) FROM json_each(digests.digest, '$.keptComments')) FROM digests ORDER BY item_id",
  },
];

export function referenceFindings(before: string, after: string): ReadonlyArray<Finding> {
  const found: Array<Finding> = [];

  for (const { name, changed, was, now } of REFERENCES) {
    if (readOnly(before, (sqlite) => count(sqlite, changed)) === 0) {
      found.push({ code: "empty-proof", detail: `the seed holds no ${name} that 0013 rewrites` });
    }

    if (
      readOnly(before, (sqlite) => rowsHash(sqlite, was)) !==
      readOnly(after, (sqlite) => rowsHash(sqlite, now))
    ) {
      found.push({
        code: "references",
        detail: `${name} are not the normalized ones, by Item and position`,
      });
    }
  }

  return found;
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

export function ownerFindings(file: string): ReadonlyArray<Finding> {
  return readOnly(file, (sqlite) => {
    const owners = count(sqlite, "SELECT count(*) AS n FROM owner WHERE key_digest IS NULL");

    return owners === 1
      ? []
      : [{ code: "owner", detail: "the owner row is missing or already holds a key" }];
  });
}
