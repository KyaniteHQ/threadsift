import assert from "node:assert/strict";

import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, it } from "vitest";

import type { LogEntry } from "../src/core/contract/log-contract.ts";
import { readLog, readLogEntries } from "../src/core/log/log-read.ts";
import {
  itemLogDropped,
  loggedDigest,
  loggedOverview,
  loggedRelated,
  loggedTopic,
  loggedVaultFile,
} from "../src/core/log/log-writes.ts";
import { digests, logEntries, topics } from "../src/core/schema/schema.ts";
import { vaultSettings } from "../src/core/schema/vault-tables.ts";
import { dueVaultNotes, everyNoteUnqueued } from "../src/core/vault-queue/vault-queue.ts";
import { instanceDatabase } from "./instance-database.ts";
import { storedItem } from "./reading-fixtures.ts";

type FileAction = Extract<LogEntry, { path: unknown }>["action"];

const TOPIC = { id: 7, key: "stars", name: "Stars" };

describe("the Log", () => {
  let stored: ReturnType<typeof instanceDatabase>;

  beforeEach(() => {
    stored = instanceDatabase();
  });

  afterEach(() => {
    stored[Symbol.dispose]();
  });

  const shown = async () =>
    (await readLog(stored.db, null)).entries.map(({ id: _id, at: _at, ...entry }) => entry);

  const topicAdded = () =>
    stored.db.insert(topics).values(TOPIC).onConflictDoNothing({ target: topics.key });

  const digested = async (title: string) => {
    const id = await storedItem(stored.db, { topicId: TOPIC.id });

    await stored.db.batch(
      loggedDigest(stored.db, { itemId: id, title, topicKey: TOPIC.key, tagKeys: "[]" }),
    );
    await stored.db
      .insert(digests)
      .values({ itemId: id, title, summary: "Short.", keyPoints: [], generation: 0, createdAt: 1 });

    return id;
  };

  const fileLogged = async (action: FileAction, path: string) => {
    await stored.db.batch(loggedVaultFile(stored.db, action, path, sql`1`));
  };

  it("names a Topic when the same batch adds it, and not when it was there", async () => {
    const once = [{ action: "topic", topic: { key: TOPIC.key, name: TOPIC.name } }];

    await stored.db.batch(loggedTopic(stored.db, TOPIC.key, topicAdded()));
    assert.deepEqual(await shown(), once);

    await stored.db.batch(loggedTopic(stored.db, TOPIC.key, topicAdded()));
    assert.deepEqual(await shown(), once);
  });

  it("sends its month to the Vault again only when it got a new line", async () => {
    const { db } = stored;

    await db.insert(vaultSettings).values({ id: 1, mode: "folder", folder: "/vault" });

    const queued = async () => {
      await db.batch(loggedVaultFile(db, "vault-file-skipped", "One.md", sql`1`));

      const notes = await dueVaultNotes(db, 10);

      await everyNoteUnqueued(db);

      return notes.map(({ subject }) => subject.kind);
    };

    assert.deepEqual(await queued(), ["log-month"]);
    assert.deepEqual(await queued(), []);
  });

  it("tells the Items added to an overview from the ones removed", async () => {
    await topicAdded();
    await stored.db.batch(loggedOverview(stored.db, TOPIC.id, { added: 3, removed: 1 }));

    assert.deepEqual(await shown(), [
      {
        action: "overview",
        topic: { key: TOPIC.key, name: TOPIC.name },
        added: 3,
        removed: 1,
      },
    ]);
  });

  it("holds the number of Related Items, and nothing for none", async () => {
    await topicAdded();

    const id = await digested("Quasar");

    assert.deepEqual(loggedRelated(stored.db, id, 0), []);

    for (const picks of [1, 4]) {
      for (const write of loggedRelated(stored.db, id, picks)) await write;

      const [entry] = await shown();

      assert.deepEqual(entry, { action: "related", item: { id, title: "Quasar" }, picks });
    }
  });

  it("names a file of the Vault once for each reason", async () => {
    await fileLogged("vault-file-skipped", "One.md");
    await fileLogged("vault-file-skipped", "One.md");
    await fileLogged("vault-file-conflict", "One.md");
    await fileLogged("vault-file-skipped", "Two.md");

    assert.deepEqual(await shown(), [
      { action: "vault-file-skipped", path: "Two.md" },
      { action: "vault-file-conflict", path: "One.md" },
      { action: "vault-file-skipped", path: "One.md" },
    ]);
  });

  it("gives a month its own entries, from its first moment up to the first of the next month", async () => {
    const [start, end] = [1000, 2000];

    for (const at of [start - 1, start, end - 1, end]) {
      await fileLogged("vault-file-skipped", `${String(at)}.md`);
      await stored.db
        .update(logEntries)
        .set({ at })
        .where(eq(logEntries.path, `${String(at)}.md`));
    }

    const entries = await readLogEntries(stored.db, null, 10, { start, end });

    assert.deepEqual(
      entries.map(({ at }) => at),
      [end - 1, start],
    );
  });

  it("loses every entry of a withdrawn Item and keeps those of the others", async () => {
    await topicAdded();

    await storedItem(stored.db);

    const kept = await digested("Kept");
    const gone = await digested("Gone");
    const later = await digested("Later");

    await itemLogDropped(stored.db, gone);

    assert.deepEqual(
      (await shown()).map((entry) => ("item" in entry ? entry.item.id : null)),
      [later, kept],
    );
  });
});
