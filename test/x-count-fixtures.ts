import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { is } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import { SQLiteDeleteBase, SQLiteUpdateBase } from "drizzle-orm/sqlite-core";

import { X_POST_ABSENT } from "../src/core/contract/x-read-note.ts";
import { publishFetched } from "../src/features/item/core/item-publish.ts";
import type { appliedResults } from "../src/features/x/core/x-check-apply.ts";
import type { Instance } from "./instance.ts";
import { insertedXItem, xAddressOf } from "./x-intake-fixtures.ts";
import { appliedUnderLease, startedRun } from "./x-lease-apply.ts";
import { xClient } from "./x-thread-client.ts";
import { authored } from "./x-thread-fixtures.ts";
import { filedXItem, heldAfterFirstDelete, withdrawalStates } from "./x-withdraw-fixtures.ts";

const REPLIED = "1000000000000000300";
const REPLIES = ["1000000000000000301", "1000000000000000302"] as const;
const WITHDRAWN = "1000000000000000303";
const QUOTED = "1000000000000000304";
const KEPT_REPLY = "1000000000000000305";
const EDITED = "1000000000000000306";
const EDITED_AWAY = "1000000000000000307";
const ENDED = "1000000000000000308";
const STALE = "1000000000000000309";
const PUBLISHED = "1000000000000000310";
const REPLACED = "1000000000000000311";
const REPLACED_REPLY = "1000000000000000312";
const FILED = "1000000000000000313";

export const COUNTED_SEEN = {
  reply: { answer: { kind: "applied", removed: 1, refreshed: 0 }, replies: 0 },
  root: { answer: { kind: "applied", removed: 0, refreshed: 0 }, absent: 1 },
  published: { answer: { kind: "applied", removed: 1, refreshed: 0 }, text: 0, generation: 1 },
  filed: { answer: { kind: "applied", removed: 1, refreshed: 0 }, key: 0, generation: 1, files: 0 },
  edited: { answer: { kind: "applied", removed: 0, refreshed: 1 } },
  passage: { answer: { kind: "applied", removed: 1, refreshed: 1 }, fetches: 1, replies: 0 },
  replaced: { answer: { kind: "applied", removed: 0, refreshed: 0 }, fetches: 0 },
  ended: { answer: { kind: "applied", removed: 0, refreshed: 0 }, absent: 1 },
  stale: { answer: { kind: "applied", removed: 0, refreshed: 0 }, absent: 1 },
};

const startsWith = (prefix: string) => (statements: ReadonlyArray<string>) =>
  statements.some((text) => text.startsWith(prefix));

const REPLY_BATCH = startsWith('delete from "highlights"');

const ROOT_BATCH = startsWith('delete from "x_verifications"');

const REFRESH_BATCH = (statements: ReadonlyArray<string>) =>
  statements.filter((text) => text.startsWith('update "items" set "pending_digest"')).length === 2;

function repliesStored(
  instance: Instance,
  itemId: number,
  kept: boolean,
  ids: ReadonlyArray<string>,
) {
  ids.forEach((id, position) => {
    instance.database.exec(
      "insert into thread_comments (item_id, source, generation, position, id, depth, kind, eligible, kept) select id, 'x', generation, ?, ?, 0, 'comment', 1, ? from items where id = ?",
      position,
      id,
      kept ? 1 : 0,
      itemId,
    );
  });
}

const ABSENT_READ = {
  concluded: X_POST_ABSENT,
  title: null,
  columns: null,
  images: [],
  files: { written: [], superseded: [] },
  suppliedDigest: null,
  unchangedAt: null,
  sameTextAt: null,
};

async function publishedAbsent(instance: Instance, itemId: number, statusId: string) {
  const { db } = instance.core;
  const { writes } = await publishFetched(
    db,
    { itemId, address: xAddressOf(statusId) },
    ABSENT_READ,
  );
  const [first, ...rest] = writes;

  if (first !== undefined) await db.batch([first, ...rest]);
}

const textOf = (statement: BatchItem<"sqlite">) =>
  is(statement, SQLiteDeleteBase) || is(statement, SQLiteUpdateBase) ? statement.toSQL().sql : "";

const results = (action: string, ids: ReadonlyArray<string>) => ids.map((id) => ({ id, action }));

const absent = (instance: Instance, statusId: string) =>
  instance.database.rowCount(
    "items",
    "normalized_url like ? and x_note = 'x-post-absent'",
    `%${statusId}`,
  );

async function appliedAfterRace(
  t: TestContext,
  instance: Instance,
  applied: Parameters<typeof appliedResults>[1],
  {
    before,
    race,
  }: { before: (statements: ReadonlyArray<string>) => boolean; race: () => void | Promise<void> },
) {
  const { db } = instance.core;
  const batch = db.batch.bind(db);
  let raced = false;
  const wrapped = t.mock.method(db, "batch", async (...args: Parameters<typeof batch>) => {
    if (!raced && before(args[0].map(textOf))) {
      raced = true;
      await race();
    }

    return batch(...args);
  });

  try {
    const answer = await appliedUnderLease(instance, applied, Date.now());

    assert.ok(raced);

    return answer;
  } finally {
    wrapped.mock.restore();
  }
}

export async function countedSeen(t: TestContext, instance: Instance) {
  const { database } = instance;
  const replied = insertedXItem(instance, REPLIED);
  const [first] = REPLIES;

  repliesStored(instance, replied, false, REPLIES);

  const reply = await appliedAfterRace(t, instance, results("delete", REPLIES), {
    before: REPLY_BATCH,
    race: () => {
      database.exec("delete from thread_comments where id = ?", first);
    },
  });

  const withdrawn = insertedXItem(instance, WITHDRAWN);
  const root = await appliedAfterRace(t, instance, results("delete", [WITHDRAWN]), {
    before: ROOT_BATCH,
    race: () => {
      database.exec("update items set x_note = 'x-post-absent' where id = ?", withdrawn);
    },
  });

  const published = insertedXItem(instance, PUBLISHED);

  database.exec("update items set post_text = 'saved post text' where id = ?", published);

  const afterPublish = await appliedAfterRace(t, instance, results("delete", [PUBLISHED]), {
    before: ROOT_BATCH,
    race: () => publishedAbsent(instance, published, PUBLISHED),
  });

  const filed = insertedXItem(instance, FILED);
  const filedKey = `items/${String(filed)}/post-1-1.md`;

  await instance.core.files.put(filedKey, new TextEncoder().encode("saved post text"));
  database.exec("update items set post_text_key = ? where id = ?", filedKey, filed);

  const afterFile = await appliedAfterRace(t, instance, results("delete", [FILED]), {
    before: ROOT_BATCH,
    race: () => publishedAbsent(instance, filed, FILED),
  });

  insertedXItem(instance, EDITED);

  const away = insertedXItem(instance, EDITED_AWAY);
  const edited = await appliedAfterRace(t, instance, results("rehydrate", [EDITED, EDITED_AWAY]), {
    before: REFRESH_BATCH,
    race: () => {
      database.exec("delete from items where id = ?", away);
    },
  });

  const quoted = insertedXItem(instance, QUOTED);

  repliesStored(instance, quoted, true, [KEPT_REPLY]);

  const passage = await appliedUnderLease(instance, results("delete", [KEPT_REPLY]), Date.now());
  const replaced = insertedXItem(instance, REPLACED);

  repliesStored(instance, replaced, true, [REPLACED_REPLY]);

  let replacement = 0;

  const afterReplace = await appliedAfterRace(t, instance, results("delete", [REPLACED_REPLY]), {
    before: ROOT_BATCH,
    race: async () => {
      assert.equal((await instance.send("DELETE", `/api/items/${String(replaced)}`)).status, 204);
      replacement = (
        await xClient(instance).saved({
          url: xAddressOf(REPLACED),
          content: JSON.stringify(authored(REPLACED)),
        })
      ).id;
    },
  });
  const ended = startedRun(instance);

  ended.end();
  insertedXItem(instance, ENDED);

  const afterEnd = await appliedUnderLease(
    instance,
    results("delete", [ENDED]),
    Date.now(),
    null,
    ended,
  );
  const stale = startedRun(instance);
  const current = startedRun(instance);

  insertedXItem(instance, STALE);

  const afterStale = await appliedUnderLease(
    instance,
    results("delete", [STALE]),
    Date.now(),
    null,
    { ...current, fence: stale.fence },
  );

  current.end();

  return {
    reply: { answer: reply, replies: database.rowCount("thread_comments", "item_id = ?", replied) },
    root: {
      answer: root,
      absent: database.rowCount("items", "id = ? and x_note = 'x-post-absent'", withdrawn),
    },
    edited: { answer: edited },
    published: {
      answer: afterPublish,
      text: database.rowCount("items", "id = ? and post_text is not null", published),
      generation: database.count("select generation as n from items where id = ?", published),
    },
    filed: {
      answer: afterFile,
      key: database.rowCount("items", "id = ? and post_text_key is not null", filed),
      generation: database.count("select generation as n from items where id = ?", filed),
      files: (await instance.core.files.list(`items/${String(filed)}/`, null, 10)).keys.length,
    },
    replaced: {
      answer: afterReplace,
      fetches: database.rowCount("jobs", "kind = 'fetch' and item_id = ?", replacement),
    },
    passage: {
      answer: passage,
      fetches: database.rowCount("jobs", "kind = 'fetch' and item_id = ?", quoted),
      replies: database.rowCount("thread_comments", "item_id = ?", quoted),
    },
    ended: { answer: afterEnd, absent: absent(instance, ENDED) },
    stale: { answer: afterStale, absent: absent(instance, STALE) },
  };
}

export async function resumedWithdrawal(
  t: TestContext,
  instance: Instance,
  statusIds: ReadonlyArray<string>,
  counted: <Value>(work: () => Promise<Value>) => Promise<{ value: Value; calls: number }>,
) {
  const itemIds = await Promise.all(
    statusIds.map((id) => filedXItem(instance, insertedXItem(instance, id))),
  );
  const run = startedRun(instance);
  const withdraw = () =>
    appliedUnderLease(instance, results("delete", statusIds), Date.now(), null, run);
  const answer = await heldAfterFirstDelete(t, instance, withdraw);
  const generations = (await withdrawalStates(instance, itemIds))
    .map((state) => state.generation)
    .toSorted((a, b) => a - b);
  const held = { answer, counts: run.counts(), generations };
  const resumed = await counted(withdraw);

  run.end();

  return { held, resumed, states: await withdrawalStates(instance, itemIds) };
}
