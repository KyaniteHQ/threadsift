import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { catalogKey } from "../src/core/contract/catalog-key.ts";
import { DIGEST_FAILURES } from "../src/core/contract/digest-failure.ts";
import { HIGHLIGHT_STATUSES } from "../src/core/contract/highlight-contract.ts";
import { FAILURE_REASONS, KINDS, SOURCES } from "../src/core/contract/item-contract.ts";
import { RELATED_MAX } from "../src/core/contract/related-contract.ts";
import { WAITING_STATES } from "../src/core/contract/waiting-contract.ts";
import { X_POST_ROLES } from "../src/core/contract/x-post-contract.ts";
import { lineVerdict } from "../src/features/backup/core/restore-registry.ts";
import { knownTable } from "../src/features/backup/core/restore-rows.ts";
import { instanceDatabase } from "./instance-database.ts";
import { TABLE_ROWS, TABLES } from "./table-rows.ts";
import type { Cell, Row, TableName } from "./table-rows.ts";

type Groups = ReadonlyArray<Readonly<Record<string, ReadonlyArray<Cell>>>>;

const UNKNOWN = "bogus";
const ENDLESS = "context ".repeat(10_000);
const POST_TEXT_KEY = "items/1/post-1-0.md";
const IMAGE_KEY = "items/1/img-1-0-0.png";

const NOT_COMPARED: Readonly<Record<string, string>> = {
  items_reading_progress_check: "no code writes the column and no Export holds it",
  items_read_at_end_check: "no code writes the column and no Export holds it",
};

const GROUPS: Readonly<Partial<Record<TableName, Groups>>> = {
  items: [
    { kind: [...KINDS, UNKNOWN], source: [...SOURCES, UNKNOWN] },
    { post_text: [null, "", "text"], post_text_key: [null, POST_TEXT_KEY] },
    { reason: [null, ...FAILURE_REASONS, UNKNOWN] },
    { digest_marker: [null, ...DIGEST_FAILURES, UNKNOWN] },
  ],
  threads: [{ source: ["x", "reddit", UNKNOWN] }],
  thread_comments: [{ source: ["x", UNKNOWN] }],
  x_posts: [{ role: [...X_POST_ROLES, UNKNOWN] }, { start: [-1, 0, 1], length: [-1, 0, 1] }],
  media: [
    {
      role: ["photo", "author-picture", UNKNOWN],
      outcome: ["stored", "failed"],
      file_key: [null, IMAGE_KEY],
      content_type: [null, "image/png"],
      size: [null, 1],
    },
  ],
  digests: [
    { key_points: ['["K"]', "{}", "["] },
    { from_comments: ['[{"comment":"c1","text":"A line."}]', "[]", "{}", "["] },
  ],
  supplied_digests: [
    { key_points: ['["K"]', "{}", "["] },
    { kept_comments: ["[]", "{}", "["] },
    { tags: ['["tag"]', "{}", "["] },
  ],
  highlights: [{ status: HIGHLIGHT_STATUSES, start: [null, 0, 1] }],
  related_items: [
    { item_id: [1, 2], related_id: [1, 2] },
    { position: [-1, 0, RELATED_MAX - 1, RELATED_MAX] },
    { reason: ["", "\u0000", "\u0000a", "a"] },
  ],
  bookmark_window: [{ id: [1, 2] }, { pages: ["", "[]"] }],
  waiting_links: [{ state: [...WAITING_STATES, UNKNOWN] }],
};

const MISFITS = ["\u0001 {misfit", '{"misfit":true}'];

const TAKES_ANY_TEXT: Readonly<Partial<Record<TableName, ReadonlyArray<string>>>> = {
  items: ["normalized_url", "original_url", "title", "author", "community", "post_text"],
  item_aliases: ["normalized_url", "address"],
  github_repos: ["description", "language", "license"],
  thread_comments: ["id", "parent_id", "author", "body"],
  x_posts: ["id", "author"],
  x_authors: ["display_name"],
  media: ["source_url", "content_type", "alt"],
  digests: ["title"],
  supplied_digests: ["title", "topic"],
  highlights: ["comment_id", "exact", "prefix", "suffix", "note"],
  notes: ["body"],
  related_items: ["reason"],
  imports: ["name", "cursor"],
};

function rowsOf(table: TableName): ReadonlyArray<Row> {
  return (GROUPS[table] ?? []).flatMap((group) =>
    Object.entries(group).reduce<ReadonlyArray<Row>>(
      (rows, [column, cells]) =>
        rows.flatMap((row) => cells.map((cell) => ({ ...row, [column]: cell }))),
      [TABLE_ROWS[table]],
    ),
  );
}

const TableSchema = z.object({ sql: z.string() });

const CHECK = /\bcheck\s*\(/giu;
const CHECK_NAME = /constraint\s+["`]?(\w+)["`]?\s+check/giu;
const CHECK_FAILED = /^CHECK constraint failed: (\w+)/u;

const NamedSchema = z.object({ name: z.string() });

const NUMBERED_TABLES =
  "select name from sqlite_master where type = 'table' and sql like '%autoincrement%'";

const named = (name: string) => ({ name, key: catalogKey(name) });

function verdictOf(table: TableName, row: Row) {
  return lineVerdict(knownTable(table), { ...TABLE_ROWS[table], ...row });
}

describe("Restore accepts a row exactly when the CHECKs of its table do", () => {
  const cleanup = new DisposableStack();
  let database: DatabaseSync;

  beforeAll(() => {
    const { file } = cleanup.use(instanceDatabase());

    database = cleanup.use(new DatabaseSync(file, { enableForeignKeyConstraints: false }));
  });

  afterAll(() => {
    cleanup.dispose();
  });

  const failedCheck = (table: string, row: Row): string | null => {
    const columns = Object.keys(row);

    database.exec("begin");

    try {
      database
        .prepare(
          `insert into ${table} (${columns.join(", ")}) values (${columns.map(() => "?").join(", ")})`,
        )
        .run(...Object.values(row));

      return null;
    } catch (error) {
      const failed = error instanceof Error ? CHECK_FAILED.exec(error.message)?.[1] : undefined;

      if (failed === undefined) throw error;

      return failed;
    } finally {
      database.exec("rollback");
    }
  };

  it.each(TABLES)("%s", (table) => {
    const definitions = z
      .array(TableSchema)
      .parse(database.prepare("select sql from sqlite_master where name = ?").all(table))
      .map(({ sql }) => sql)
      .join("\n");
    const names = Array.from(definitions.matchAll(CHECK_NAME), ([, name = ""]) => name);
    const declared = names.filter((name) => NOT_COMPARED[name] === undefined);
    const spec = knownTable(table);
    const failed = new Set<string>();

    const differing = rowsOf(table).flatMap((row) => {
      const check = failedCheck(table, row);
      const verdict = lineVerdict(spec, row);

      if (check !== null) failed.add(check);

      return (check === null) === (verdict === "valid") ? [] : [{ row, check, verdict }];
    });

    assert.equal(
      names.length,
      Array.from(definitions.matchAll(CHECK)).length,
      "each CHECK needs a constraint name, or this test cannot see it",
    );
    assert.deepEqual(differing, []);
    assert.deepEqual(
      declared.filter((name) => !failed.has(name)),
      [],
      "each CHECK needs a row here that it refuses",
    );
  });

  it("refuses an id in any table that is below 1 or leaves no next id", () => {
    const numbered = z.array(NamedSchema).parse(database.prepare(NUMBERED_TABLES).all());
    const names = new Set(numbered.map(({ name }) => name));
    const held = TABLES.filter((table) => names.has(table));
    const takes = (id: number) => held.filter((table) => verdictOf(table, { id }) === "valid");

    assert.notEqual(held.length, 0);
    assert.deepEqual(takes(1), held);
    assert.deepEqual(
      [-1, 0, Number.MAX_SAFE_INTEGER].flatMap((id) => takes(id)),
      [],
    );
  });

  it("refuses a file name whose job id leaves no next id", () => {
    const picture = { outcome: "stored", content_type: "image/png", size: 1 };

    const verdictsOf = (job: number) => [
      verdictOf("items", { post_text_key: `items/1/post-${String(job)}-0.md` }),
      verdictOf("media", { ...picture, file_key: `items/1/img-${String(job)}-0-0.png` }),
    ];

    assert.deepEqual(verdictsOf(1), ["valid", "valid"]);
    assert.ok(!verdictsOf(Number.MAX_SAFE_INTEGER).includes("valid"));
  });

  it("refuses a name or a title that Save would change or refuse", () => {
    const taken = [
      verdictOf("tags", named("Caf\u00E9")),
      verdictOf("supplied_digests", { topic: "Topic", tags: '["Caf\u00E9"]' }),
    ];
    const refused = ["a\u0007b", " tag", "t\u200Bag", "\u200B", "\uD800", ""].flatMap((text) => [
      verdictOf("tags", named(text)),
      verdictOf("topics", named(text)),
      verdictOf("supplied_digests", { topic: text }),
      verdictOf("supplied_digests", { tags: JSON.stringify([text]) }),
    ]);
    const altered = ["A\u0007b", " Text", "\uD800"].flatMap((text) =>
      (["digests", "supplied_digests"] as const).map((table) => verdictOf(table, { title: text })),
    );

    assert.deepEqual(new Set(taken), new Set(["valid"]));
    assert.deepEqual(new Set([...refused, ...altered]), new Set(["format"]));
  });

  it.each([
    ["tr", "valid"],
    ["fil", "valid"],
    ["TR", "format"],
    ["Turkish", "format"],
    ["", "format"],
  ])("answers for the language %j: %s", (code, verdict) => {
    assert.deepEqual(
      [verdictOf("digests", { language: code }), verdictOf("digests", { post_language: code })],
      [verdict, verdict],
    );
  });

  it("refuses a Short-link alias that ends at another link to resolve", () => {
    const [post, share] = ["comments/abc/a_post/", "s/AbC123"].map((path) =>
      verdictOf("item_aliases", { address: `https://www.reddit.com/r/library/${path}` }),
    );

    assert.equal(post, "valid");
    assert.notEqual(share, "valid");
  });

  it("refuses a Waiting link with a user name and a password in its address", () => {
    for (const column of ["normalized_url", "typed_url"]) {
      assert.notEqual(
        verdictOf("waiting_links", { [column]: "https://ada:quill@late.test/" }),
        "valid",
        column,
      );
    }
  });

  it("refuses a Highlight whose quote is empty, whose context or note has no end, or whose note has no revision", () => {
    const refused = [
      { exact: "" },
      { exact: " " },
      { prefix: ENDLESS },
      { suffix: ENDLESS },
      { note: ENDLESS },
      { note_revision: -1 },
      { note_revision: null },
    ];

    assert.equal(verdictOf("highlights", { exact: "a quote" }), "valid");
    assert.deepEqual(
      refused.filter((cells) => verdictOf("highlights", cells) === "valid"),
      [],
    );
  });
});

function takenMisfits(table: TableName): ReadonlyArray<string> {
  const spec = knownTable(table);
  const row = TABLE_ROWS[table];

  assert.deepEqual(
    Object.keys(row),
    spec.columns.map(({ name }) => name),
    `give each backup column of ${table} a value in TABLE_ROWS`,
  );
  assert.equal(lineVerdict(spec, row), "valid", `TABLE_ROWS needs a ${table} row to accept`);

  return Array.from(spec.names).filter((name) =>
    MISFITS.some((misfit) => lineVerdict(spec, { ...row, [name]: misfit }) === "valid"),
  );
}

describe("Restore refuses a value that its column cannot mean", () => {
  it.each(TABLES)("%s", (table) => {
    assert.deepEqual(
      takenMisfits(table),
      TAKES_ANY_TEXT[table] ?? [],
      `a column of ${table} takes other values than before: give it a schema in the cells of its backup table, or name it in TAKES_ANY_TEXT when any text is right`,
    );
  });
});
