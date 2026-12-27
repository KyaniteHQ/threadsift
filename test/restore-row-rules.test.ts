import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { DIGEST_FAILURES } from "../src/core/contract/digest-failure.ts";
import { HIGHLIGHT_STATUSES } from "../src/core/contract/highlight-contract.ts";
import { FAILURE_REASONS, KINDS, SOURCES } from "../src/core/contract/item-contract.ts";
import { LOG_ACTIONS } from "../src/core/contract/log-actions.ts";
import { PROPOSAL_KINDS, PROPOSAL_STATES } from "../src/core/contract/proposal-contract.ts";
import { RELATED_MAX } from "../src/core/contract/related-contract.ts";
import { DAY_MS } from "../src/core/contract/time-units.ts";
import { X_POST_ROLES } from "../src/core/contract/x-post-contract.ts";
import { BACKUP_TABLES } from "../src/features/backup/core/backup-tables.ts";
import { lineVerdict } from "../src/features/backup/core/restore-registry.ts";
import { knownTable } from "../src/features/backup/core/restore-rows.ts";
import { instanceDatabase } from "./instance-database.ts";

type Cell = string | number | null;

type Row = Readonly<Record<string, Cell>>;

interface Cases {
  readonly base: Row;
  readonly groups: ReadonlyArray<Readonly<Record<string, ReadonlyArray<Cell>>>>;
}

const UNKNOWN = "bogus";
const POST_TEXT_KEY = "items/1/post-1-0.md";
const IMAGE_KEY = "items/1/img-1-0-0.png";

const NOT_COMPARED: Readonly<Record<string, string>> = {
  ai_tasks_purpose_check: "no zip carries purpose or release",
  log_start_is_one_row: "checkedOneRow refuses the row",
  reddit_settings_is_one_row: "checkedOneRow refuses the row",
  catalog_is_one_row: "checkedOneRow refuses the row",
};

const DECLINED: Cases = {
  base: { low_id: 1, high_id: 2 },
  groups: [{ low_id: [1, 2, 3], high_id: [1, 2, 3] }],
};

const proposed = (from: string, into: string, more: Row = {}): Cases => ({
  base: { proposal_id: 1, kind: "", [from]: 1, [into]: 2, ...more },
  groups: [{ kind: [...PROPOSAL_KINDS, UNKNOWN], [from]: [1, 2], [into]: [1, 2] }],
});

const named = (subject: string): Cases => ({
  base: { proposal_id: 1, kind: "", [subject]: 1 },
  groups: [{ kind: [...PROPOSAL_KINDS, UNKNOWN] }],
});

const CASES: Readonly<Record<string, Cases>> = {
  items: {
    base: {
      id: 1,
      source: "article",
      kind: "article",
      normalized_url: "https://example.com/a",
      original_url: "https://example.com/a",
      saved_at: 1,
      title: null,
      author: null,
      community: null,
      fetched_at: null,
      reason: null,
      fetch_result: null,
      post_text: null,
      posted_at: null,
      generation: 0,
      digest_marker: null,
      topic_id: null,
      reading_progress: null,
      read_to_end: 0,
      resurfaced_on: null,
      post_text_key: null,
      article_words: null,
      x_note: null,
    },
    groups: [
      { kind: [...KINDS, UNKNOWN], source: [...SOURCES, UNKNOWN], article_words: [null, 0, 1] },
      { article_words: [-1, 1.5] },
      { post_text: [null, "", "text"], post_text_key: [null, POST_TEXT_KEY] },
      { reason: [null, ...FAILURE_REASONS, UNKNOWN] },
      { digest_marker: [null, ...DIGEST_FAILURES, UNKNOWN] },
      { reading_progress: [null, 0, 1, 1.5, 100, 101] },
      { resurfaced_on: [null, 0, 1, DAY_MS, DAY_MS + 1] },
    ],
  },
  threads: {
    base: {
      item_id: 1,
      source: "reddit",
      generation: 0,
      reported: null,
      archived_at: null,
      linked_url: null,
      post_link: null,
      x_api_read: 0,
    },
    groups: [
      {
        source: ["reddit", "x", UNKNOWN],
        archived_at: [null, 1],
        linked_url: [null, "https://example.com/a"],
        post_link: [null, "https://example.com/a"],
        x_api_read: [0, 1],
      },
    ],
  },
  thread_comments: {
    base: {
      item_id: 1,
      source: "reddit",
      generation: 0,
      position: 0,
      id: "c1",
      parent_id: null,
      depth: 0,
      kind: "comment",
      author: null,
      body: null,
      score: null,
      posted_at: null,
      eligible: 1,
      by_author: 0,
      kept: 0,
    },
    groups: [{ source: ["reddit", "x", UNKNOWN] }],
  },
  x_posts: {
    base: {
      item_id: 1,
      id: "20",
      role: "post",
      position: 0,
      author: "someone",
      posted_at: 1,
      start: null,
      length: null,
    },
    groups: [
      { role: [...X_POST_ROLES, UNKNOWN] },
      { start: [null, -1, 0, 1], length: [null, -1, 0, 1] },
    ],
  },
  media: {
    base: {
      id: 1,
      item_id: 1,
      kind: "image",
      role: "photo",
      source_url: "https://example.com/a.png",
      final_url: null,
      position: 0,
      outcome: "failed",
      reason: "timeout",
      file_key: null,
      content_type: null,
      size: null,
      alt: "",
      width: null,
      height: null,
    },
    groups: [
      {
        kind: ["image", "video"],
        role: ["photo", "author-picture", UNKNOWN],
        outcome: ["stored", "failed", "linked"],
        reason: [null, "timeout"],
        file_key: [null, IMAGE_KEY],
        content_type: [null, "image/png"],
        size: [null, 1],
      },
    ],
  },
  digests: {
    base: {
      id: 1,
      item_id: 1,
      title: "Title",
      summary: "Summary.",
      key_points: '["K"]',
      comments_read: null,
      task_id: null,
      provider: null,
      model: null,
      generation: 0,
      created_at: 1,
    },
    groups: [{ key_points: ['["K"]', "{}", "["] }],
  },
  supplied_digests: {
    base: {
      id: 1,
      item_id: 1,
      title: "Title",
      topic: "Topic",
      tags: '["tag"]',
      summary: "Summary.",
      key_points: '["K"]',
      kept_comments: "[]",
    },
    groups: [
      { key_points: ['["K"]', "{}", "["] },
      { kept_comments: ["[]", "{}", "["] },
      { tags: ['["tag"]', "{}", "["] },
    ],
  },
  highlights: {
    base: {
      id: 1,
      item_id: 1,
      comment_id: null,
      exact: "words",
      prefix: "",
      suffix: "",
      hint: 0,
      created_at: 1,
      status: "attached",
      start: 0,
    },
    groups: [{ status: HIGHLIGHT_STATUSES, start: [null, 0, 1] }],
  },
  related_items: {
    base: { item_id: 1, related_id: 2, position: 0, reason: "Because." },
    groups: [
      { item_id: [1, 2], related_id: [1, 2] },
      { position: [-1, 0, RELATED_MAX - 1, RELATED_MAX] },
      { reason: ["", "\u0000", "\u0000a", "a"] },
    ],
  },
  log_entries: {
    base: {
      id: 1,
      at: 1,
      action: "topic",
      title: null,
      path: null,
      topic: null,
      tags: null,
      added: null,
      removed: null,
      picks: null,
      item_id: null,
      topic_id: null,
      merged_from: null,
      merged_into: null,
      moved: null,
    },
    groups: [{ action: [...LOG_ACTIONS, UNKNOWN], path: [null, "a.md"] }],
  },
  proposals: {
    base: { id: 1, kind: "tag-merge", reason: "Because.", state: "open", created_at: 1 },
    groups: [
      {
        kind: [...PROPOSAL_KINDS, UNKNOWN],
        state: [...PROPOSAL_STATES, UNKNOWN],
        reason: [null, "", "\u0000", "\u0000a", "a"],
      },
    ],
  },
  tag_merge_proposals: proposed("from_tag_id", "into_tag_id"),
  topic_merge_proposals: proposed("from_topic_id", "into_topic_id"),
  highlight_lost_proposals: named("highlight_id"),
  overview_gap_proposals: named("topic_id"),
  items_disagree_proposals: proposed("from_item_id", "into_item_id", {
    from_digest: 1,
    into_digest: 2,
  }),
  declined_tag_pairs: DECLINED,
  declined_topic_pairs: DECLINED,
  pins: {
    base: {
      id: 1,
      kind: "tag-merge",
      from_key: "a",
      from_name: "a",
      into_tag_id: 1,
      into_topic_id: null,
      created_at: 1,
    },
    groups: [
      {
        kind: ["tag-merge", "topic-merge", UNKNOWN],
        into_tag_id: [null, 1],
        into_topic_id: [null, 1],
      },
    ],
  },
  disagreement_pins: {
    base: {
      id: 1,
      low_item_id: 1,
      high_item_id: 2,
      low_digest: 1,
      high_digest: 2,
      reason: "Because.",
      created_at: 1,
    },
    groups: [{ low_item_id: [1, 2, 3], high_item_id: [1, 2, 3] }, { reason: ["", "\u0000", "a"] }],
  },
  ai_tasks: {
    base: {
      id: 1,
      kind: "digest",
      inputs: "{}",
      input_revision: 1,
      executor: "ai-sdk",
      attempts: 1,
      deadline: 1,
      state: "done",
      result: null,
      refusal: null,
      status: null,
      provider: null,
      model: null,
      item_id: 1,
    },
    groups: [{ id: [1, 2] }],
  },
  topics: { base: { id: 1, key: "a", name: "A" }, groups: [{ id: [1, 2] }] },
  tags: { base: { id: 1, key: "a", name: "A" }, groups: [{ id: [1, 2] }] },
  bookmark_window: {
    base: { id: 1, pages: "[]", created_at: 1, updated_at: 1 },
    groups: [{ id: [1, 2] }, { pages: ["", "[]"] }],
  },
};

function rowsOf({ base, groups }: Cases): ReadonlyArray<Row> {
  return groups.flatMap((group) =>
    Object.entries(group).reduce<ReadonlyArray<Row>>(
      (rows, [column, cells]) =>
        rows.flatMap((row) => cells.map((cell) => ({ ...row, [column]: cell }))),
      [base],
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

function verdictOf(table: string, row: Row) {
  return lineVerdict(knownTable(table), { ...CASES[table]?.base, ...row });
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

  it.each(Object.keys(BACKUP_TABLES))("%s", (table) => {
    const definitions = z
      .array(TableSchema)
      .parse(database.prepare("select sql from sqlite_master where name = ?").all(table))
      .map(({ sql }) => sql)
      .join("\n");
    const names = Array.from(definitions.matchAll(CHECK_NAME), ([, name = ""]) => name);
    const declared = names.filter((name) => NOT_COMPARED[name] === undefined);
    const rows = CASES[table] === undefined ? [] : rowsOf(CASES[table]);
    const spec = knownTable(table);
    const failed = new Set<string>();

    const differing = rows.flatMap((row) => {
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

  it("refuses an id in any table that leaves no next id", () => {
    const numbered = z.array(NamedSchema).parse(database.prepare(NUMBERED_TABLES).all());
    const restored = numbered.filter(({ name }) => Object.hasOwn(BACKUP_TABLES, name));

    const verdicts = restored.map(({ name }) => [
      name,
      CASES[name] === undefined ? "no row in CASES" : verdictOf(name, { id: 1 }),
      verdictOf(name, { id: Number.MAX_SAFE_INTEGER }),
    ]);

    assert.notEqual(verdicts.length, 0);

    assert.deepEqual(
      verdicts.filter(([, small, largest]) => small !== "valid" || largest === "valid"),
      [],
    );
  });

  it("refuses a file name whose job id leaves no next id", () => {
    const picture = { outcome: "stored", reason: null, content_type: "image/png", size: 1 };

    const verdictsOf = (job: number) => [
      verdictOf("items", { post_text_key: `items/1/post-${String(job)}-0.md` }),
      verdictOf("media", { ...picture, file_key: `items/1/img-${String(job)}-0-0.png` }),
    ];

    assert.deepEqual(verdictsOf(1), ["valid", "valid"]);
    assert.ok(!verdictsOf(Number.MAX_SAFE_INTEGER).includes("valid"));
  });
});
