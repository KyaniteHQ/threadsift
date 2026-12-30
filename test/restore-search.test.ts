import assert from "node:assert/strict";

import { afterAll, afterEach, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { repositoryWrites } from "../src/features/item/core/repositories.ts";
import { exportedZip, savedLibrary } from "./export-restore-fixtures.ts";
import type { SavedLibrary } from "./export-restore-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { keepPassage } from "./passage-fixtures.ts";
import { readerOf, replyOf, threadOf } from "./reader-thread-fixtures.ts";
import { watchedSearchSteps } from "./restore-fixtures.ts";
import { fresh, restoredVersion } from "./restore-generation-fixtures.ts";
import { DIGEST } from "./x-thread-client.ts";

const KEPT = "1000000000000001000";

const PartSchema = z.object({
  item: z.number(),
  kind: z.string(),
  body: z.string(),
  folded: z.string(),
  highlight: z.number().nullable(),
});

type Part = z.infer<typeof PartSchema>;

function partsOf(instance: Instance): ReadonlyArray<Part> {
  return instance.database.rows(
    PartSchema,
    "select item_id as item, kind, body, folded, highlight_id as highlight from search_parts order by item_id, kind, iif(kind = 'post-text', id, 0), highlight_id, body",
  );
}

async function deleted(instance: Instance, path: string, answer: 200 | 204): Promise<void> {
  const { status, body } = await instance.send("DELETE", path);

  assert.equal(status, answer, body);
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
    target = await Instance.start({
      secretKey: SECRET_KEY,
      wrapDatabase: (db) =>
        watchedSearchSteps(db, async (ids) => {
          steps.push(ids);
          if (target !== undefined) await afterRead(target, steps.length);
        }),
    });
    await target.setUp();
    const done = await restoredVersion(target, zip);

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
      threadId = await readerOf(() => source).paste(KEPT, {
        content: threadOf(KEPT),
        digest: {
          ...DIGEST,
          tags: ["backups", "sqlite"],
          keptComments: [replyOf(KEPT, 3), replyOf(KEPT, 6)],
        },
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
        "key-points",
        "note",
        "post-text",
        "repository",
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
            200,
          ),
        (part) => (part.highlight === marked.highlightId ? [] : [part]),
      ],
      [
        "the owner deletes an Item",
        (into) => deleted(into, `/api/items/${String(marked.itemId)}`, 204),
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
      [
        "the title of its first Item changes",
        (into) => {
          into.database.exec("update items set title = 'fresh' where id = ?", small[0] ?? 0);
        },
        (part) => [
          part.item === small[0] && part.kind === "title"
            ? { ...part, body: "fresh", folded: "fresh" }
            : part,
        ],
      ],
    ])(
      "builds a step again when %s after the step read it, whichever guard holds the Item",
      async (_, change, expected) => {
        let isChanged = false;
        const { steps, parts } = await restoredSteps(zip, async (into, step) => {
          if (step !== 1) return;
          await change(into);
          isChanged = true;
        });

        assert.ok(isChanged, "the change failed, and the step ran again for that reason");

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
    const source = await fresh(t);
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

  it("counts the ids of the Kept comments in the byte budget", async (t) => {
    const source = await fresh(t);
    const { paste: pasteThread } = readerOf(() => source);
    const saved = async (post: string) => {
      const id = await pasteThread(post, {
        content: threadOf(post),
        digest: { ...DIGEST, keptComments: [replyOf(post, 6)] },
      });
      await source.settledItem(id);

      return id;
    };
    const first = await saved("1000000000000001100");
    const second = await saved("1000000000000001200");
    source.database.exec(
      "update thread_comments set id = id || printf('%.*c', 900000, 'x') where kept = 1",
    );

    const { steps } = await restoredSteps(await exportedZip(source));

    assert.deepEqual(steps, [[first], [second]]);
  });
});
