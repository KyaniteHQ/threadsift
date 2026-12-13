import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { SessionStateSchema } from "../src/core/contract/access-wire.ts";
import { CursorSchema } from "../src/core/contract/restore-contract.ts";
import { RowSchema, WINNING_TEXT, WINNING_TITLE, withReplaced } from "./export-refresh-fixtures.ts";
import { firstLongText } from "./export-restore-fixtures.ts";
import type { SavedLibrary } from "./export-restore-fixtures.ts";
import { postTextKey } from "./file-store-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { replacedZips } from "./restore-check-variants.ts";
import {
  failedAfterRetries,
  restoreProgress,
  restoredDone,
  settledRestore,
  startedRestore,
} from "./restore-fixtures.ts";
import {
  dataStartOf,
  directoryOf,
  entriesOf,
  entryMatching,
  manifestOf,
  recordLines,
  rootOf,
  withRecordLines,
  withoutEntry,
  zipOf,
} from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

export const WRONG_KEY = "tso_" + "x".repeat(43);

export async function databaseNameOf(instance: Instance): Promise<string> {
  const session = await instance.read("GET", "/api/session", SessionStateSchema);

  assert.ok(session.state === "signed-in", `the session check answers ${session.state}`);

  return session.database;
}

const THREAD_ID = 1000;

const REPLACED_IDS = Array.from({ length: 600 }, (_, at) => THREAD_ID + at);

const THREAD = {
  source: "reddit",
  generation: 1,
  reported: 600,
  archived_at: null,
  linked_url: null,
  post_link: null,
  follow_ups: 0,
  follow_up_ids: null,
  x_api_read: 0,
  x_attribution: null,
};

const COMMENT = {
  source: "reddit",
  generation: 1,
  parent_id: null,
  depth: 0,
  kind: "comment",
  author: "first",
  body: "A comment.",
  score: 3,
  posted_at: 1_700_000_100_000,
  eligible: 1,
  kept: 0,
};

type Change = readonly [
  table: string,
  change: (lines: ReadonlyArray<string>) => ReadonlyArray<string>,
];

function withReplacedThread(entries: Entries): Entries {
  const item = RowSchema.parse(JSON.parse(recordLines(entries, "items")[0] ?? ""));
  const items = REPLACED_IDS.map((id) =>
    JSON.stringify({
      ...item,
      id,
      normalized_url: `https://example.com/replaced/${String(id)}`,
      topic_id: null,
      post_text_key: null,
      article_words: null,
    }),
  );
  const thread = items.slice(0, 1).map((line) =>
    JSON.stringify({
      ...RowSchema.parse(JSON.parse(line)),
      source: "reddit",
      kind: "reddit-post",
      community: "links",
    }),
  );
  const comments = REPLACED_IDS.map((_, position) =>
    JSON.stringify({ item_id: THREAD_ID, position, id: `c${String(position)}`, ...COMMENT }),
  );
  const changes: ReadonlyArray<Change> = [
    ["topics", () => []],
    ["items", (lines) => [...thread, ...items.slice(1), ...lines]],
    ["threads", (lines) => [...lines, JSON.stringify({ item_id: THREAD_ID, ...THREAD })]],
    ["thread_comments", (lines) => [...lines, ...comments]],
  ];
  const prepared = changes.reduce(
    (held, [table, change]) => withRecordLines(held, table, change),
    entries,
  );

  return withReplaced(
    prepared,
    REPLACED_IDS.map((id) => ({ id, attempt: 1 })),
  );
}

async function gaveUpHeld(instance: Instance, run: () => Promise<number>, held: string) {
  instance.database.exec(
    `create trigger held before insert on ${held} begin select raise(abort, 'held'); end`,
  );

  const id = await run();
  const failed = await failedAfterRetries(instance);

  instance.database.exec("drop trigger held");
  assert.equal(failed.state === "failed" && failed.failure, "gave-up");

  return id;
}

export async function resumedReplaced(t: TestContext, zip: Uint8Array): Promise<void> {
  const into = await Instance.start();

  t.after(() => into.close());
  await into.setUp();

  const entries = await entriesOf(zip);
  const bytes = zipOf(withReplacedThread(entries));
  const named = await databaseNameOf(into);
  const id = await gaveUpHeld(into, () => startedRestore(into, bytes), "items");
  const cursorOf = () => CursorSchema.parse(JSON.parse(restoreProgress(into, id).cursor));
  const resumed = async () => {
    assert.equal((await into.send("POST", `/api/restore/${String(id)}/resume`)).status, 202);

    return id;
  };

  assert.deepEqual([cursorOf().entry?.table, cursorOf().line], ["items", 500]);
  assert.deepEqual([restoreProgress(into, id).restored, await databaseNameOf(into)], ["{}", named]);
  await gaveUpHeld(
    into,
    resumed,
    "thread_comments when (select count(*) from thread_comments) >= 500",
  );

  const winning = entryMatching(
    await directoryOf(bytes),
    "/again/1/records/thread_comments.1.jsonl",
  );
  const { entry, line, offset } = cursorOf();

  assert.deepEqual(
    [entry?.table, entry?.start, line],
    ["thread_comments", dataStartOf(winning), 500],
  );
  assert.ok(offset > 0);
  await resumed();

  const done = await restoredDone(into);

  assert.equal(
    done.restored["items"],
    (manifestOf(entries).tables["items"]?.rows ?? 0) + REPLACED_IDS.length,
  );
  assert.equal(into.database.rowCount("thread_comments", "item_id = ?", THREAD_ID), 600);
  assert.deepEqual(
    Object.values(done.dropped).filter((count) => count > 0),
    [],
  );
  assert.notEqual(await databaseNameOf(into), named);
}

const LOGICAL_TABLES = ["items", "digests", "ai_tasks"];

async function restoredLogicalRows(
  source: Instance,
  into: Instance,
  entries: Entries,
  library: SavedLibrary,
): Promise<void> {
  const { valid, refused } = replacedZips(entries, library);
  const settled = await [...refused, valid].reduce(async (before, zip) => {
    const statuses = await before;

    await startedRestore(into, zipOf(zip));

    return [...statuses, await settledRestore(into, ["done", "failed"])];
  }, Promise.resolve<ReadonlyArray<Awaited<ReturnType<typeof settledRestore>>>>([]));
  const done = settled.at(-1);

  assert.deepEqual(
    settled.map((status) => status.state === "failed" && status.failure),
    [...refused.map(() => "format"), false],
  );
  assert.ok(done?.state === "done");
  assert.deepEqual(
    LOGICAL_TABLES.map((table) => done.restored[table]),
    LOGICAL_TABLES.map((table) => manifestOf(entries).tables[table]?.rows),
  );
  assert.deepEqual(
    Object.values(done.dropped).filter((count) => count > 0),
    [],
  );
  assert.deepEqual(done.unfinished, { kind: "recorded", items: 0 });

  const { highlightedId } = library;
  const [read, kept, long] = await Promise.all([
    into.detail(highlightedId),
    source.detail(highlightedId),
    into.detail(firstLongText(library).id),
  ]);

  assert.deepEqual(
    [read.title, read.note.body, read.highlights.items.map(({ status }) => status), long.postText],
    [WINNING_TITLE, kept.note.body, ["attached"], WINNING_TEXT],
  );
}

export async function replacedRestored(
  source: Instance,
  entries: Entries,
  library: SavedLibrary,
): Promise<Instance> {
  const into = await Instance.start({ secretKey: SECRET_KEY });
  let restored = false;

  try {
    await into.setUp();
    await restoredLogicalRows(source, into, entries, library);
    restored = true;

    return into;
  } finally {
    if (!restored) await into.close();
  }
}

export const withoutPostText = (entries: Entries, id: number) =>
  [
    withoutEntry(entries, `${rootOf(entries)}${postTextKey(id)}`),
    withReplaced(entries, [{ id, attempt: 1 }]),
  ] as const;

export const NO_TEXT = { post_text_key: null, article_words: null, postText: null };

export async function storedText(instance: Instance, id: number) {
  const [columns] = instance.database.rows(
    RowSchema,
    "select post_text_key, article_words from items where id = ?",
    id,
  );

  return { ...columns, postText: (await instance.detail(id)).postText };
}
