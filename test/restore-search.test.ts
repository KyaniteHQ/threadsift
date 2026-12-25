import assert from "node:assert/strict";

import { afterAll, afterEach, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import type { Database } from "../src/core/kernel/database.ts";
import { repositoryWrites } from "../src/features/item/core/repositories.ts";
import { exportedZip, savedLibrary } from "./export-restore-fixtures.ts";
import type { SavedLibrary } from "./export-restore-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { keepPassage } from "./lost-highlight-fixtures.ts";
import { readerOf, threadOf } from "./reader-thread-fixtures.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";
import { DIGEST } from "./x-thread-client.ts";

const StepReadSchema = z
  .tuple([z.array(z.object({ id: z.number(), extras: z.string() })).min(1)])
  .rest(z.unknown());

const PartSchema = z.object({
  item: z.number(),
  kind: z.string(),
  body: z.string(),
  folded: z.string().nullable(),
  highlight: z.number().nullable(),
});

type Part = z.infer<typeof PartSchema>;

function partsOf(instance: Instance): ReadonlyArray<Part> {
  return instance.database.rows(
    PartSchema,
    "select item_id as item, kind, body, folded, highlight_id as highlight from search_parts order by item_id, kind, iif(kind = 'post-text', id, 0), highlight_id, body",
  );
}

async function deleted(instance: Instance, path: string): Promise<void> {
  const { status, body } = await instance.send("DELETE", path);

  assert.ok(status === 200 || status === 204, body);
}

type AfterRead = (target: Instance, step: number) => Promise<void> | void;

describe("a Restore builds the search index in steps of many Items", () => {
  let target: Instance | undefined;

  afterEach(async () => {
    await target?.close();
    target = undefined;
  });

  const restoredSteps = async (zip: Uint8Array, afterRead: AfterRead = () => {}) => {
    const steps: Array<ReadonlyArray<number>> = [];
    const watched = (db: Database): Database => {
      const batch = db.batch.bind(db);

      db.batch = async (statements) => {
        const answer = await batch(statements);
        const read = StepReadSchema.safeParse(answer);

        if (read.success && target !== undefined) {
          steps.push(read.data[0].map(({ id }) => id));
          await afterRead(target, steps.length);
        }

        return answer;
      };

      return db;
    };

    target = await Instance.start({ secretKey: SECRET_KEY, wrapDatabase: watched });
    await target.setUp();
    await startedRestore(target, zip);
    const done = await restoredDone(target);

    assert.ok(Object.values(done.dropped).every((dropped) => dropped === 0));

    return { steps, parts: partsOf(target) };
  };

  describe("of a library with every kind of text", () => {
    let source: Instance;
    let library: SavedLibrary;
    let threadId: number;
    let marked: Readonly<{ itemId: number; highlightId: number }>;
    let zip: Uint8Array;
    let small: ReadonlyArray<number>;
    let filed: ReadonlyArray<number>;

    beforeAll(async () => {
      source = await Instance.start();
      await source.setUp();
      library = await savedLibrary(source, { inlineText: 8, linkOnly: 12, fileText: 2 });
      filed = [...library.longTexts.keys()];
      small = library.ids.filter((id) => !filed.includes(id));
      const itemId = small[7] ?? 0;
      marked = { itemId, highlightId: await keepPassage(source, itemId, "quartz seam") };
      const { db } = source.core;
      const [stored, ...parts] = repositoryWrites(db, small[9] ?? 0, {
        description: "A repository of quartz",
        stars: 1,
        language: null,
        license: null,
        topics: ["minerals"],
        pushedAt: null,
      });
      assert.ok(stored !== undefined);
      await db.batch([stored, ...parts]);
      threadId = await readerOf(() => source).paste("kept", {
        content: threadOf("kept"),
        digest: { ...DIGEST, tags: ["backups", "sqlite"], keptComments: ["c3", "c6"] },
      });
      await source.settledItem(threadId);
      zip = await exportedZip(source);
    });

    afterAll(() => source.close());

    it("takes all small Items in one step and each Item with a text file in its own, and brings every search part back", async () => {
      const { steps, parts } = await restoredSteps(zip);

      assert.deepEqual(steps, [small, ...filed.map((id) => [id]), [threadId]]);
      assert.deepEqual([...new Set(parts.map(({ kind }) => kind))].toSorted(), [
        "comment",
        "digest-title",
        "highlight",
        "note",
        "post-text",
        "repository",
        "summary",
        "tags",
        "title",
      ]);
      assert.ok(
        parts.filter(({ item, kind }) => item === filed[0] && kind === "post-text").length > 1,
      );
      assert.deepEqual(parts, partsOf(source));
    });

    it("leaves one part for each text when the index already holds parts of an Item in the step", async () => {
      const { steps, parts } = await restoredSteps(zip, (into, step) => {
        if (step !== 1) return;
        into.database.exec(
          "insert into search_parts (item_id, kind, body, folded) values (?, 'title', 'stale', 'stale')",
          marked.itemId,
        );
        into.database.exec(
          "insert into search_parts (item_id, kind, body, folded, highlight_id) select item_id, 'highlight', exact, exact, id from highlights where id = ?",
          marked.highlightId,
        );
      });

      assert.equal(steps.length, 4);
      assert.deepEqual(parts, partsOf(source));
    });

    it.each<
      readonly [
        string,
        (into: Instance) => Promise<void> | void,
        (part: Part) => ReadonlyArray<Part>,
      ]
    >([
      [
        "the owner deletes a Highlight",
        (into) =>
          deleted(
            into,
            `/api/items/${String(marked.itemId)}/highlights/${String(marked.highlightId)}`,
          ),
        (part) => (part.highlight === marked.highlightId ? [] : [part]),
      ],
      [
        "the owner deletes an Item",
        (into) => deleted(into, `/api/items/${String(marked.itemId)}`),
        (part) => (part.item === marked.itemId ? [] : [part]),
      ],
      [
        "a title changes",
        (into) => {
          into.database.exec("update items set title = 'fresh' where id = ?", marked.itemId);
        },
        (part) => [
          part.item === marked.itemId && part.kind === "title"
            ? { ...part, body: "fresh", folded: "fresh" }
            : part,
        ],
      ],
    ])(
      "builds a step again when %s after the step read it, also past the Items of the first guard",
      async (_, change, expected) => {
        const { steps, parts } = await restoredSteps(zip, async (into, step) => {
          if (step === 1) await change(into);
        });

        assert.equal(steps.length, 5);
        assert.deepEqual(steps[0], small);
        assert.equal(steps[1]?.[0], small[0]);
        assert.deepEqual(
          parts,
          partsOf(source).flatMap((part) => expected(part)),
        );
      },
    );
  });

  it("ends a step before its rows pass the byte budget, however short each Highlight is", async (t) => {
    const source = await Instance.start();
    t.onTestFinished(() => source.close());
    await source.setUp();
    const first = await paste(source, "first", { title: "First", noDigest: true });
    const second = await paste(source, "second", { title: "Second", noDigest: true });
    const third = await paste(source, "third", { title: "Third", noDigest: true });
    source.database.exec(
      "with recursive n(at) as (select 1 union all select at + 1 from n where at < 4000) insert into highlights (item_id, exact, prefix, suffix, hint, created_at, status) select items.id, 'x' || at, '', '', 0, 1, 'gone' from items join n where items.id in (?, ?)",
      first,
      second,
    );

    const { steps, parts } = await restoredSteps(await exportedZip(source));

    assert.deepEqual(steps, [[first], [second, third]]);
    assert.equal(parts.filter(({ kind }) => kind === "highlight").length, 8000);
  });
});
