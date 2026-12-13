import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { REPLACED_PAGES_PER_UNIT } from "../src/core/contract/restore-check-contract.ts";
import { CursorSchema } from "../src/core/contract/restore-contract.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { RowSchema, taskOf, withKeptItems, withReplaced } from "./replaced-zip-fixtures.ts";
import {
  failedAfterRetries,
  restoreProgress,
  restoreStatus,
  restoredDone,
  startedRestore,
} from "./restore-fixtures.ts";
import {
  dataStartOf,
  directoryOf,
  entriesOf,
  entryMatching,
  manifestOf,
  withRecordLines,
  zipOf,
} from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

const databaseNameOf = async (instance: Instance) => (await restoreStatus(instance)).database;

const THREAD_ID = 1000;

const REPLACED_IDS = Array.from({ length: 600 }, (_, at) => THREAD_ID + at);

const TASK_PAGE = 10;

const CUT = REPLACED_PAGES_PER_UNIT * TASK_PAGE;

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

const rows = (entries: Entries, table: string) => manifestOf(entries).tables[table]?.rows ?? 0;

function redditFirst(line: string): string {
  const row = RowSchema.parse(JSON.parse(line));

  return row["id"] === THREAD_ID
    ? JSON.stringify({ ...row, source: "reddit", kind: "reddit-post", community: "links" })
    : line;
}

function withReplacedThread(entries: Entries): Entries {
  const held = rows(entries, "items");
  const comments = REPLACED_IDS.map((_, position) =>
    JSON.stringify({ item_id: THREAD_ID, position, id: `c${String(position)}`, ...COMMENT }),
  );
  const changes: ReadonlyArray<Change> = [
    ["topics", () => []],
    [
      "proposals",
      (lines) =>
        lines.filter((line) => RowSchema.parse(JSON.parse(line))["kind"] !== "topic-merge"),
    ],
    ["topic_merge_proposals", () => []],
    [
      "items",
      (lines) => [...lines.slice(held).map((line) => redditFirst(line)), ...lines.slice(0, held)],
    ],
    ["threads", (lines) => [...lines, JSON.stringify({ item_id: THREAD_ID, ...THREAD })]],
    ["thread_comments", (lines) => [...lines, ...comments]],
  ];
  const prepared = changes.reduce(
    (zip, [table, change]) => withRecordLines(zip, table, change),
    withKeptItems(entries, REPLACED_IDS),
  );

  return withReplaced(
    prepared,
    REPLACED_IDS.map((id) => ({ id, attempt: 1 })),
    TASK_PAGE,
  );
}

async function gaveUpHeld(instance: Instance, run: () => Promise<number>, held: string) {
  instance.database.exec(
    `create trigger held before insert on ${held} begin select raise(abort, 'held'); end`,
  );

  try {
    const id = await run();
    const failed = await failedAfterRetries(instance);

    assert.equal(failed.state === "failed" && failed.failure, "gave-up");

    return id;
  } finally {
    instance.database.exec("drop trigger if exists held");
  }
}

export async function resumedReplaced(t: TestContext, zip: Uint8Array): Promise<void> {
  const into = await Instance.start();

  t.after(() => into.close());
  await into.setUp();

  const entries = await entriesOf(zip);
  const replaced = withReplacedThread(entries);
  const bytes = zipOf(replaced);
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
  const renamed = await databaseNameOf(into);

  assert.deepEqual(
    [entry?.table, entry?.start, line, renamed === named],
    ["thread_comments", dataStartOf(winning), 500, false],
  );
  assert.ok(offset > 0);

  const cut = rows(entries, "ai_tasks") + CUT;
  const sides = [CUT - 1, CUT].map((at) => taskOf(replaced, REPLACED_IDS[at] ?? 0));
  const stored = () => sides.map((task) => into.database.rowCount("ai_tasks", "id = ?", task));

  await gaveUpHeld(
    into,
    resumed,
    `ai_tasks when (select count(*) from ai_tasks) >= ${String(cut)}`,
  );
  assert.deepEqual(
    [cursorOf().entry?.table, cursorOf().line, stored(), await databaseNameOf(into)],
    ["ai_tasks", cut, [1, 0], renamed],
  );
  await resumed();

  const done = await restoredDone(into);

  assert.deepEqual(
    ["items", "ai_tasks", "digests"].map((table) => done.restored[table]),
    [
      rows(entries, "items") + REPLACED_IDS.length,
      rows(replaced, "ai_tasks"),
      rows(replaced, "digests"),
    ],
  );
  assert.deepEqual(stored(), [1, 1]);
  assert.equal(into.database.rowCount("thread_comments", "item_id = ?", THREAD_ID), 600);
  assert.deepEqual(
    Object.values(done.dropped).filter((count) => count > 0),
    [],
  );

  const last = await databaseNameOf(into);

  assert.deepEqual([last === named, last === renamed], [false, false]);
}

async function identityChanges(zip: Uint8Array): Promise<number> {
  const into = await Instance.start();

  try {
    await into.setUp();
    into.database.exec("create table identity_changes (value text not null)");
    into.database.exec(
      "create trigger identity_changed after update of value on database_identity begin insert into identity_changes values (new.value); end",
    );
    await startedRestore(into, zip);
    await restoredDone(into);

    return into.database.rowCount("identity_changes");
  } finally {
    await into.close();
  }
}

export async function identityChangesBySeededRestore(): Promise<readonly [number, number]> {
  const empty = await Instance.start();

  try {
    await empty.setUp();

    const seededOnly = await identityChanges(await exportedZip(empty));

    assert.equal(
      (await empty.send("PUT", "/api/settings/reddit", { archiveFill: false })).status,
      200,
    );

    return [seededOnly, await identityChanges(await exportedZip(empty))];
  } finally {
    await empty.close();
  }
}
