import assert from "node:assert/strict";

import { afterAll, afterEach, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { exportedZip, firstLongText, savedLibrary } from "./export-restore-fixtures.ts";
import type { SavedLibrary } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { NO_AI_ADDRESS, paste, saveProvider } from "./library-fixtures.ts";
import { missingTextRestored } from "./missing-text-fixtures.ts";
import { readerOf, replyOf, threadOf } from "./reader-thread-fixtures.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";
import { DIGEST } from "./x-thread-client.ts";
import { entriesOf, manifestOf, withRecordLines, zipOf } from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

const THREAD = "1000000000000001000";

describe("a Restore counts the rows and the files it leaves out, and anchors Highlights again in the restored text", () => {
  let source: Instance;
  let library: SavedLibrary;
  let entries: Entries;
  let target: Instance;
  let threadId: number;
  let waitingId: number;

  beforeAll(async () => {
    source = await Instance.start();
    await source.setUp();
    library = await savedLibrary(source, { inlineText: 3, fileText: 1 });
    threadId = await readerOf(() => source).paste(THREAD, {
      content: threadOf(THREAD),
      digest: { ...DIGEST, keptComments: [replyOf(THREAD, 6)] },
    });
    await source.settledItem(threadId);
    waitingId = await paste(source, "waiting", { title: "unused", noDigest: true });
    source.database.exec(
      "insert into digest_x_posts (item_id, id) values (?, ?)",
      waitingId,
      THREAD,
    );
    entries = await entriesOf(await exportedZip(source));
  });

  afterAll(() => source.close());

  afterEach(() => target.close());

  const started = async (changed: Entries, prepare?: (into: Instance) => Promise<void>) => {
    target = await Instance.start({ fakeAiAddress: NO_AI_ADDRESS });
    await target.setUp();
    await prepare?.(target);

    return startedRestore(target, zipOf(changed));
  };

  const restored = async (changed: Entries, prepare?: (into: Instance) => Promise<void>) => {
    await started(changed, prepare);

    return restoredDone(target);
  };

  const withLines = (
    table: string,
    change: (lines: ReadonlyArray<string>) => ReadonlyArray<string>,
  ) => withRecordLines(entries, table, change);

  it("restores a left-out post even without a Digest", async () => {
    await restored(entries);
    assert.equal(target.database.rowCount("digests", "item_id = ?", waitingId), 0);
    assert.equal(
      target.database.rowCount("digest_x_posts", "item_id = ? and id = ?", waitingId, THREAD),
      1,
    );
  });

  it("leaves out an Item whose Topic the zip lacks, the Digest of that Item, a duplicate Digest and an orphan Note, counts them in dropped, finds an Item by a Kept comment and queues the Digest an Item waits for", async () => {
    const orphan = withLines("notes", (lines) =>
      lines.map((line) =>
        line.replace(`"item_id":${String(library.highlightedId)}`, '"item_id":9999'),
      ),
    );

    const changed = withRecordLines(orphan, "items", (lines) =>
      lines.map((line) => {
        const row = z.looseObject({ id: z.number() }).parse(JSON.parse(line));
        return row.id === library.highlightedId ? JSON.stringify({ ...row, topic_id: 9999 }) : line;
      }),
    );
    const repeated = withRecordLines(changed, "digests", (lines) => [...lines, ...lines.slice(-1)]);
    const done = await restored(repeated, saveProvider);

    const { tables } = manifestOf(entries);

    assert.deepEqual(
      [done.restored["items"], done.dropped["items"]],
      [(tables["items"]?.rows ?? 0) - 1, 1],
    );
    assert.deepEqual(
      [done.restored["digests"], done.dropped["digests"]],
      [(tables["digests"]?.rows ?? 0) - 1, 2],
    );
    assert.deepEqual([done.restored["notes"], done.dropped["notes"]], [0, 1]);
    assert.equal(target.database.rowCount("items", "id = ?", library.highlightedId), 0);

    const queued = target.database.rowCount(
      "jobs",
      "kind = 'digest' and item_id = ? and state in ('queued', 'running')",
      waitingId,
    );
    const found = await Promise.all(
      ["sixth", "third"].map(async (word) =>
        (await target.read("GET", `/api/v1/items?q=${word}`, ItemListResponseSchema)).items.map(
          ({ id }) => id,
        ),
      ),
    );

    assert.deepEqual([done.queuedDigests, queued], [1, 1]);
    assert.deepEqual(found, [[threadId], []]);
  });

  it("counts a stored file the zip lacks as missing, keeps the Item and shows it with no text", async () => {
    await missingTextRestored(entries, firstLongText(library).id, restored);
  });
});
