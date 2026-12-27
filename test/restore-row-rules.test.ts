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

const only = (base: Row): Cases => ({ base, groups: [] });

const DECLINED: Cases = {
  base: { low_id: 1, high_id: 2 },
  groups: [{ low_id: [1, 2, 3], high_id: [1, 2, 3] }],
};

const proposed = (kind: string, from: string, into: string, more: Row = {}): Cases => ({
  base: { proposal_id: 1, kind, [from]: 1, [into]: 2, ...more },
  groups: [{ kind: [...PROPOSAL_KINDS, UNKNOWN], [from]: [1, 2], [into]: [1, 2] }],
});

const named = (kind: string, subject: string): Cases => ({
  base: { proposal_id: 1, kind, [subject]: 1 },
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
  tag_merge_proposals: proposed("tag-merge", "from_tag_id", "into_tag_id"),
  topic_merge_proposals: proposed("topic-merge", "from_topic_id", "into_topic_id"),
  highlight_lost_proposals: named("highlight-lost", "highlight_id"),
  overview_gap_proposals: named("overview-gap", "topic_id"),
  items_disagree_proposals: proposed("items-disagree", "from_item_id", "into_item_id", {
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
  item_aliases: only({
    normalized_url: "https://example.com/b",
    address: "https://example.com/b",
    item_id: 1,
  }),
  github_repos: only({
    item_id: 1,
    description: null,
    stars: 1,
    language: null,
    license: null,
    topics: "[]",
    pushed_at: null,
  }),
  x_authors: only({
    item_id: 1,
    handle: "someone",
    display_name: "Someone",
    picture_media_id: null,
  }),
  notes: only({ item_id: 1, body: "Words", revision: 1, created_at: 1, updated_at: 1 }),
  ai_tasks: only({
    id: 1,
    kind: "digest",
    inputs: "{}",
    input_revision: 1,
    executor: "api",
    attempts: 1,
    deadline: 1,
    state: "done",
    result: null,
    refusal: null,
    status: null,
    provider: null,
    model: null,
    item_id: 1,
  }),
  topics: only({ id: 1, key: "a topic", name: "A topic" }),
  tags: only({ id: 1, key: "a tag", name: "A tag" }),
  topic_pages: only({
    topic_id: 1,
    overview: null,
    revision: 1,
    built_from: "[]",
    failure: null,
    updated_at: 1,
  }),
  topic_checks: only({ topic_id: 1, members: "1", checked_at: 1 }),
  imports: only({ name: "reddit", cursor: "a", created_at: 1, updated_at: 1 }),
  bookmark_window: {
    base: { id: 1, pages: "20", created_at: 1, updated_at: 1 },
    groups: [{ id: [1, 2] }, { pages: ["", "[]"] }],
  },
};

const MISFITS = ["\u0001 {misfit", '{"misfit":true}'];

const TAKES_ANY_TEXT: Readonly<Record<string, ReadonlyArray<string>>> = {
  items: ["normalized_url", "original_url", "title", "author", "community", "post_text"],
  item_aliases: ["normalized_url", "address"],
  github_repos: ["description", "language", "license"],
  threads: ["linked_url", "post_link"],
  thread_comments: ["id", "parent_id", "author", "body"],
  x_posts: ["id", "author"],
  x_authors: ["handle", "display_name"],
  media: ["source_url", "final_url", "content_type", "alt"],
  digests: ["title", "summary", "provider", "model"],
  supplied_digests: ["title", "topic", "summary"],
  highlights: ["comment_id", "exact", "prefix", "suffix"],
  notes: ["body"],
  related_items: ["reason"],
  ai_tasks: ["kind", "inputs", "executor", "result", "refusal", "provider", "model"],
  topic_pages: ["overview"],
  topic_checks: ["members"],
  log_entries: ["title", "topic", "merged_from", "merged_into"],
  proposals: ["reason"],
  disagreement_pins: ["reason"],
  imports: ["name", "cursor"],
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
});

function takenMisfits(table: string): ReadonlyArray<string> {
  const base = CASES[table]?.base;

  if (base === undefined) return [];

  const spec = knownTable(table);

  assert.equal(lineVerdict(spec, base), "valid", `${table} needs a row that Restore accepts`);

  return spec.columns
    .map(({ name }) => name)
    .filter((name) =>
      MISFITS.some((misfit) => lineVerdict(spec, { ...base, [name]: misfit }) === "valid"),
    );
}

describe("Restore refuses a value that its column cannot mean", () => {
  it.each(Object.keys(BACKUP_TABLES))("%s", (table) => {
    assert.deepEqual(takenMisfits(table), TAKES_ANY_TEXT[table] ?? []);
  });
});
