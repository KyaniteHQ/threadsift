import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { catalogKey } from "../src/core/contract/catalog-key.ts";
import { DIGEST_FAILURES } from "../src/core/contract/digest-failure.ts";
import { HIGHLIGHT_STATUSES } from "../src/core/contract/highlight-contract.ts";
import { FAILURE_REASONS, KINDS, SOURCES } from "../src/core/contract/item-contract.ts";
import { RELATED_MAX } from "../src/core/contract/related-contract.ts";
import { DAY_MS } from "../src/core/contract/time-units.ts";
import { X_POST_ROLES } from "../src/core/contract/x-post-contract.ts";
import { LOG_ACTIONS } from "../src/core/schema/log-tables.ts";
import { PROPOSAL_KINDS, PROPOSAL_STATES } from "../src/core/schema/proposal-tables.ts";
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
  log_start_is_one_row: "checkedOneRow refuses the row",
  reddit_settings_is_one_row: "checkedOneRow refuses the row",
  catalog_is_one_row: "checkedOneRow refuses the row",
};

const STORED_TOPIC_FAILURES = [
  "gave-up",
  "invalid-effort",
  "wrong-key",
  "model-not-found",
  "no-json",
  "declined",
  "cut-off",
  "unreachable",
  "timeout",
  "refused",
  "redirected",
  "provider-busy",
  "not-configured",
  "cli-not-started",
  "provider-unavailable",
  "key-needed",
  "secret-missing",
  "bot-error",
  "bot-busy",
];

const proposed = (from: string, into: string): Groups => [
  { kind: [...PROPOSAL_KINDS, UNKNOWN], [from]: [1, 2], [into]: [1, 2] },
];

const NAMED: Groups = [{ kind: [...PROPOSAL_KINDS, UNKNOWN] }];

const GROUPS: Readonly<Partial<Record<TableName, Groups>>> = {
  items: [
    { kind: [...KINDS, UNKNOWN], source: [...SOURCES, UNKNOWN] },
    { post_text: [null, "", "text"], post_text_key: [null, POST_TEXT_KEY] },
    { reason: [null, ...FAILURE_REASONS, UNKNOWN] },
    { digest_marker: [null, ...DIGEST_FAILURES, UNKNOWN] },
    { reading_progress: [null, 0, 1, 1.5, 100, 101], read_to_end: [0, 1] },
    { resurfaced_on: [null, 0, 1, DAY_MS, DAY_MS + 1] },
  ],
  threads: [
    {
      source: ["reddit", "x", UNKNOWN],
      archived_at: [null, 1],
      linked_url: [null, "https://example.com/a"],
      post_link: [null, "https://example.com/a"],
    },
  ],
  thread_comments: [{ source: ["reddit", "x", UNKNOWN] }],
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
  digests: [{ key_points: ['["K"]', "{}", "["] }],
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
  topic_pages: [{ failure: [null, ...STORED_TOPIC_FAILURES] }],
  log_entries: [{ action: [...LOG_ACTIONS, UNKNOWN], path: [null, "a.md"] }],
  proposals: [
    {
      kind: [...PROPOSAL_KINDS, UNKNOWN],
      state: [...PROPOSAL_STATES, UNKNOWN],
      reason: [null, "", "\u0000", "\u0000a", "a"],
    },
  ],
  tag_merge_proposals: proposed("from_tag_id", "into_tag_id"),
  topic_merge_proposals: proposed("from_topic_id", "into_topic_id"),
  highlight_lost_proposals: NAMED,
  overview_gap_proposals: NAMED,
  items_disagree_proposals: proposed("from_item_id", "into_item_id"),
  pins: [
    {
      kind: ["tag-merge", "topic-merge", UNKNOWN],
      into_tag_id: [null, 1],
      into_topic_id: [null, 1],
    },
  ],
  disagreement_pins: [
    { low_item_id: [1, 2, 3], high_item_id: [1, 2, 3] },
    { reason: ["", "\u0000", "a"] },
  ],
  bookmark_window: [{ id: [1, 2] }, { pages: ["", "[]"] }],
};

const MISFITS = ["\u0001 {misfit", '{"misfit":true}'];

const TAKES_ANY_TEXT: Readonly<Partial<Record<TableName, ReadonlyArray<string>>>> = {
  items: ["normalized_url", "original_url", "title", "author", "community", "post_text"],
  item_aliases: ["normalized_url", "address"],
  github_repos: ["description", "language", "license"],
  threads: ["linked_url", "post_link"],
  thread_comments: ["id", "parent_id", "author", "body"],
  x_posts: ["id", "author"],
  x_authors: ["display_name"],
  media: ["source_url", "content_type", "alt"],
  digests: ["title", "summary"],
  supplied_digests: ["title", "topic", "summary"],
  highlights: ["comment_id", "exact", "prefix", "suffix"],
  notes: ["body"],
  related_items: ["reason"],
  topic_pages: ["overview"],
  topic_checks: ["members"],
  log_entries: ["title", "topic", "merged_from", "merged_into"],
  proposals: ["reason"],
  pins: ["from_key"],
  disagreement_pins: ["reason"],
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

  it("refuses a name, a title, a Summary or a merge Pin key that Save would change or refuse", () => {
    const digest = { title: "Title", summary: "One.\nTwo." };
    const taken = [
      verdictOf("tags", named("Caf\u00E9")),
      verdictOf("supplied_digests", { ...digest, topic: "Topic", tags: '["Caf\u00E9"]' }),
      verdictOf("pins", { from_key: "caf\u00E9" }),
    ];
    const refused = ["a\u0007b", " tag", "t\u200Bag", "\u200B", "\uD800", ""].flatMap((text) => [
      verdictOf("tags", named(text)),
      verdictOf("topics", named(text)),
      verdictOf("supplied_digests", { topic: text }),
      verdictOf("supplied_digests", { tags: JSON.stringify([text]) }),
      verdictOf("pins", { from_key: text }),
    ]);
    const altered = ["A\u0007b", " Text", "\uD800"].flatMap((text) =>
      (["digests", "supplied_digests"] as const).flatMap((table) => [
        verdictOf(table, { title: text }),
        verdictOf(table, { summary: text }),
      ]),
    );

    assert.deepEqual(new Set(taken), new Set(["valid"]));
    assert.deepEqual(new Set([...refused, ...altered]), new Set(["format"]));
    assert.equal(verdictOf("pins", { from_key: "Caf\u00E9" }), "format");
  });

  it("refuses a Short-link alias that ends at another link to resolve", () => {
    const [post, share] = ["comments/abc/a_post/", "s/AbC123"].map((path) =>
      verdictOf("item_aliases", { address: `https://www.reddit.com/r/library/${path}` }),
    );

    assert.equal(post, "valid");
    assert.notEqual(share, "valid");
  });

  it("refuses a Highlight whose quote is empty or whose context has no end", () => {
    const refused = [{ exact: "" }, { exact: " " }, { prefix: ENDLESS }, { suffix: ENDLESS }];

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
