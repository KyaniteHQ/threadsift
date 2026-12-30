import assert from "node:assert/strict";

import { is } from "drizzle-orm";
import { SQLiteSelectBase } from "drizzle-orm/sqlite-core";
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { z } from "zod";

import { HighlightConflictSchema } from "../src/core/contract/highlight-contract.ts";
import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import {
  NOTE_MAX_CODE_POINTS,
  NoteConflictSchema,
  NoteResponseSchema,
} from "../src/core/contract/note-contract.ts";
import { assertRestoredAlike, exportChanging, readyEntries } from "./export-change-run.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { highlightPath, keepPassage, notePassage, textHolding } from "./passage-fixtures.ts";

const PASSAGE = "The numbat passage.";

const PartSchema = z.object({ highlight: z.number(), body: z.string() });

function readsHighlight(queries: Parameters<Instance["core"]["db"]["batch"]>[0]): boolean {
  return queries.some(
    (query) => is(query, SQLiteSelectBase) && query.toSQL().sql.includes('"note_revision"'),
  );
}

describe("the owner's note on a Highlight", () => {
  let instance: Instance;
  let pasted = 0;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

  const freshItem = (postText = textHolding(PASSAGE)) => {
    pasted += 1;

    return paste(instance, `noted-${String(pasted)}`, {
      title: "Noted",
      postText,
      noDigest: true,
    });
  };

  const freshHighlight = async () => {
    const itemId = await freshItem();
    const id = await keepPassage(instance, itemId, PASSAGE);

    return { itemId, id, path: highlightPath(itemId, id) };
  };

  const put = (path: string, body: string, revision: number) =>
    instance.send("PUT", `${path}/note`, { body, revision });

  const remove = (path: string, noteRevision: number) =>
    instance.send("DELETE", path, { noteRevision });

  const highlightsOf = async (itemId: number) => (await instance.detail(itemId)).highlights.items;

  const noteOf = async (itemId: number) => (await highlightsOf(itemId))[0]?.note;

  const partsOf = (itemId: number) =>
    instance.database.rows(
      PartSchema,
      "select highlight_id as highlight, body from search_parts where kind = 'highlight' and item_id = ? order by highlight_id",
      itemId,
    );

  const found = async (q: string) =>
    (await instance.read("GET", `/api/v1/items?q=${q}`, ItemListResponseSchema)).items.map(
      ({ id, match }) => ({ id, match }),
    );

  it("is saved, changed and cleared, each with the next revision, and a repeat of a save changes nothing", async () => {
    const { itemId, path } = await freshHighlight();
    const steps = [
      { body: "First words", note: { body: "First words", revision: 1 } },
      { body: "Other words", note: { body: "Other words", revision: 2 } },
      { body: " \n\u2003", note: { body: null, revision: 3 } },
    ];

    for (const { body, note } of steps) {
      const answers = [
        await put(path, body, note.revision - 1),
        await put(path, body, note.revision - 1),
      ];
      const { revision } = await instance.detail(itemId);

      assert.deepEqual(
        answers.map((answer) => [answer.status, NoteResponseSchema.parse(JSON.parse(answer.body))]),
        answers.map(() => [200, { note, itemRevision: revision }]),
      );
      assert.deepEqual(await noteOf(itemId), note);
    }
  });

  it("refuses a save of an older revision with the current note, also when a save arrives after the note was cleared", async () => {
    const { itemId, path } = await freshHighlight();

    await notePassage(instance, path, "First words");
    await notePassage(instance, path, "", 1);

    const late = await put(path, "First words", 0);

    assert.equal(late.status, 409);
    assert.deepEqual(NoteConflictSchema.parse(JSON.parse(late.body)).note, {
      body: null,
      revision: 2,
    });
    assert.deepEqual(await noteOf(itemId), { body: null, revision: 2 });
  });

  it("keeps one of two saves that read the same revision before either writes, and refuses the other", async () => {
    const { itemId, id, path } = await freshHighlight();
    const bodies = ["From the phone", "From the desk"];
    const { db } = instance.core;
    const batch = db.batch.bind(db);
    const bothRead = Promise.withResolvers<null>();
    let reads = 0;

    vi.spyOn(db, "batch").mockImplementation(async (...args: Parameters<typeof batch>) => {
      const rows = await batch(...args);

      if (readsHighlight(args[0])) {
        reads += 1;
        if (reads === bodies.length) bothRead.resolve(null);
        await bothRead.promise;
      }

      return rows;
    });

    const answers = await Promise.all(bodies.map((body) => put(path, body, 0)));
    const kept = bodies.find((_, at) => answers[at]?.status === 200);

    assert.ok(kept !== undefined);
    assert.ok(answers.some(({ status }) => status === 409));
    assert.deepEqual(await noteOf(itemId), { body: kept, revision: 1 });
    assert.deepEqual(partsOf(itemId), [{ highlight: id, body: `${PASSAGE}\n${kept}` }]);
  });

  it("goes with its Highlight, which stays when the screen that removes it shows an older note", async () => {
    const { itemId, id, path } = await freshHighlight();

    await notePassage(instance, path, "Written on the phone");

    const [held] = await highlightsOf(itemId);
    const parts = partsOf(itemId);
    const stale = await remove(path, 0);

    assert.equal(stale.status, 409);
    assert.deepEqual(HighlightConflictSchema.parse(JSON.parse(stale.body)).highlight, held);
    assert.deepEqual(await highlightsOf(itemId), [held]);
    assert.deepEqual(partsOf(itemId), parts);

    assert.equal((await remove(path, 1)).status, 200);
    assert.equal((await remove(path, 1)).status, 404);
    assert.equal((await put(path, "Too late", 1)).status, 404);
    assert.deepEqual([await highlightsOf(itemId), partsOf(itemId)], [[], []]);

    const again = await keepPassage(instance, itemId, PASSAGE);

    assert.notEqual(again, id);
    assert.deepEqual(await noteOf(itemId), { body: null, revision: 0 });
  });

  it("is refused under the id of another Item", async () => {
    const { itemId, id } = await freshHighlight();
    const other = highlightPath(await freshItem(), id);

    assert.equal((await put(other, "Misplaced", 0)).status, 404);
    assert.equal((await remove(other, 0)).status, 404);
    assert.deepEqual(await noteOf(itemId), { body: null, revision: 0 });
  });

  it.each([
    { name: "of the maximum length", body: "🌞".repeat(NOTE_MAX_CODE_POINTS), status: 200 },
    { name: "above the maximum length", body: "a".repeat(NOTE_MAX_CODE_POINTS + 1), status: 400 },
    { name: "with a leading NUL", body: "\u0000kept", status: 200 },
    { name: "with a lone surrogate", body: "\uD83C", status: 400 },
    { name: "of a zero-width space", body: "\u200B", status: 200 },
  ])("$name is kept whole or refused whole", async ({ body, status }) => {
    const { itemId, path } = await freshHighlight();

    assert.equal((await put(path, body, 0)).status, status);
    assert.deepEqual(
      await noteOf(itemId),
      status === 200 ? { body, revision: 1 } : { body: null, revision: 0 },
    );
  });

  it("is found by search on its own Highlight, also when two hold the same words, until it changes", async () => {
    const itemId = await freshItem(`The bettong. ${textHolding("The bettong.")}`);
    const first = await keepPassage(instance, itemId, "The bettong.");
    const second = await keepPassage(instance, itemId, "The bettong.", 1);

    await notePassage(instance, highlightPath(itemId, first), "Ask the potoroo");
    await notePassage(instance, highlightPath(itemId, second), "Ask the pademelon");
    assert.deepEqual(await found("pademelon"), [
      { id: itemId, match: { kind: "highlight", text: "Ask the pademelon" } },
    ]);

    await notePassage(instance, highlightPath(itemId, first), "", 1);
    assert.deepEqual(partsOf(itemId), [
      { highlight: first, body: "The bettong." },
      { highlight: second, body: "The bettong.\nAsk the pademelon" },
    ]);
    assert.deepEqual(await found("potoroo"), []);
  });

  it("stays when the page is saved again without the passage", async () => {
    const { itemId, path } = await freshHighlight();

    await notePassage(instance, path, "Still mine");
    await paste(instance, `noted-${String(pasted)}`, {
      title: "Noted",
      postText: textHolding("Something else."),
      noDigest: true,
    });

    const [held] = await highlightsOf(itemId);

    assert.deepEqual(
      [held?.status, held?.note],
      ["unattached", { body: "Still mine", revision: 1 }],
    );
  });

  it("is in the Export as it was last saved, also when it changes while the Export runs", async () => {
    const { path } = await freshHighlight();

    await notePassage(instance, path, "Before the Export");

    const exported = await exportChanging(instance, () =>
      notePassage(instance, path, "While the Export ran", 1),
    );

    await assertRestoredAlike(instance, await readyEntries(instance, exported), [
      "select id, exact, note, note_revision from highlights order by id",
      "select highlight_id, body, folded from search_parts where kind = 'highlight' order by highlight_id",
    ]);
  });
});
