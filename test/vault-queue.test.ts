import assert from "node:assert/strict";

import { sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, it } from "vitest";

import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { VaultNoteFailure } from "../src/core/contract/vault-note-failure.ts";
import type { VaultSubject } from "../src/core/schema/vault-subject.ts";
import { vaultSettings } from "../src/core/schema/vault-tables.ts";
import {
  dueVaultNotes,
  dueVaultNotesOf,
  noteConflicted,
  parkVaultNote,
  queueVaultNote,
} from "../src/core/vault-queue/vault-queue.ts";
import { databaseOf, instanceDatabase } from "./instance-database.ts";
import { storedItem } from "./reading-fixtures.ts";

const ALWAYS = sql`1`;

const item = (id: number): VaultSubject => ({ kind: "item", item: id });
const topic = (id: number): VaultSubject => ({ kind: "topic", topic: id });

describe("the queue of Vault notes", () => {
  let stored: ReturnType<typeof instanceDatabase>;

  beforeEach(async () => {
    stored = instanceDatabase();
    await stored.db.insert(vaultSettings).values({ id: 1, mode: "folder", folder: "/vault" });
  });

  afterEach(() => {
    stored[Symbol.dispose]();
  });

  const queue = async (...subjects: ReadonlyArray<VaultSubject>) => {
    for (const subject of subjects) await queueVaultNote(stored.db, subject, ALWAYS);
  };

  const due = async (limit = 10) =>
    (await dueVaultNotes(stored.db, limit)).map(({ subject }) => subject);

  it("gives each kind of note its own limit, oldest first", async () => {
    await queue(topic(1), item(1), topic(2), item(2), { kind: "index" }, topic(3), item(3));

    const {
      item: items,
      topic: topics,
      shared,
    } = await dueVaultNotesOf(stored.db, {
      item: 2,
      topic: 1,
      shared: 4,
    });

    assert.deepEqual(
      [items, topics, shared].map((notes) => notes.map(({ subject }) => subject)),
      [[item(1), item(2)], [topic(1)], [{ kind: "index" }]],
    );
    assert.deepEqual(await due(3), [topic(1), item(1), topic(2)]);
  });

  it("gives the note that lists the months of the Log last, however long it waits", async () => {
    await queue({ kind: "log" }, { kind: "index" }, item(1));

    assert.deepEqual(await due(), [{ kind: "index" }, item(1), { kind: "log" }]);
    assert.deepEqual(await due(2), [{ kind: "index" }, item(1)]);
  });

  it("holds a note back for one minute after a failure or a conflict, or until its subject changes again", async () => {
    await queue(item(1), item(2));

    const [failed, conflicted] = await dueVaultNotes(stored.db, 2);

    assert.ok(failed !== undefined && conflicted !== undefined);

    const before = Date.now();

    await parkVaultNote(stored.db, failed, new VaultNoteFailure("log-unreadable"));
    await noteConflicted(stored.db, { path: "Two.md", sequence: conflicted.sequence }, ALWAYS);

    const after = Date.now();
    const times = databaseOf(stored.file);

    for (const pick of ["min", "max"]) {
      const until = times.count(`select ${pick}(retry_at) as n from mirror_notes`);

      assert.ok(until >= before + MINUTE_MS && until <= after + MINUTE_MS);
    }

    assert.deepEqual(await due(), []);
    await queue(item(2));
    assert.deepEqual(await due(), [item(2)]);
  });

  it("holds back the note of an Item while a job of that Item is open", async () => {
    const [busy, idle] = [await storedItem(stored.db), await storedItem(stored.db)];

    await queue(topic(busy), item(busy), item(idle));
    databaseOf(stored.file).exec(
      "insert into jobs (kind, item_id, address, state, next_attempt_at, attempts, stale_requeues) values ('fetch', ?, 'https://example.com/1', 'queued', 9000000000000, 0, 0)",
      busy,
    );
    assert.deepEqual(await due(), [topic(busy), item(idle)]);

    databaseOf(stored.file).exec("update jobs set state = 'done'");
    assert.deepEqual(await due(), [topic(busy), item(busy), item(idle)]);
  });
});
