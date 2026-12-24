import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { HighlightsPageResponseSchema } from "../src/core/contract/highlights-page-wire.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import {
  highlightStatus,
  ColumnsSchema,
  listedIds,
  keepLostHighlight,
  keepPassage,
  proposalRows,
  proposeLost,
  repaste,
  textHolding,
} from "./lost-highlight-fixtures.ts";
import { removeProposals } from "./proposal-seed.ts";

const IdSchema = z.object({ id: z.number() });

const partsOf = (instance: Instance, highlightId: number) =>
  instance.database.rows(
    IdSchema,
    "select id from search_parts where kind = 'highlight' and highlight_id = ?",
    highlightId,
  );

describe("Accept of a lost-Highlight row", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("removes the Highlight and its search part, keeps the Proposal as accepted, and leaves the Item, its Note and its other Highlights", async () => {
    const lost = await keepLostHighlight(instance, "removal", "gone", "the first passage");
    const reader = await instance.detail(lost.itemId);
    const other = await keepPassage(instance, lost.itemId, "A long sentence that comes after");

    await instance.read("PUT", `/api/items/${String(lost.itemId)}/note`, z.unknown(), {
      body: "Keep this note",
      revision: reader.note.revision,
    });

    const id = await proposeLost(instance, lost.highlightId);

    assert.equal(partsOf(instance, lost.highlightId).length, 1);

    const answer = await instance.send("POST", `/api/proposals/${String(id)}/accept`);

    assert.deepEqual([answer.status, answer.body], [200, JSON.stringify({ state: "done" })]);
    assert.equal(highlightStatus(instance, lost.highlightId), undefined);
    assert.deepEqual(partsOf(instance, lost.highlightId), []);
    assert.deepEqual(
      proposalRows(instance).map((row) => [row.id, row.state, row.reason]),
      [[id, "accepted", null]],
    );

    const state = await instance.send("GET", `/api/proposals/${String(id)}`);

    assert.deepEqual([state.status, state.body], [200, JSON.stringify({ state: "accepted" })]);

    const remaining = await instance.detail(lost.itemId);

    assert.deepEqual(
      remaining.highlights.items.map(({ id: each }) => each),
      [other],
    );
    assert.equal(remaining.note.body, "Keep this note");

    const page = await instance.read("GET", "/api/highlights", HighlightsPageResponseSchema);

    assert.equal(
      page.entries.some((entry) => entry.kind === "highlight" && entry.id === lost.highlightId),
      false,
    );

    const again = await instance.send("POST", `/api/proposals/${String(id)}/accept`);

    assert.deepEqual([again.status, again.body], [409, JSON.stringify({ error: "not-open" })]);
    removeProposals(instance);
  });

  it("answers 409 not-current for a Highlight that is found again, and keeps it and the row", async () => {
    const lost = await keepLostHighlight(
      instance,
      "found-again",
      "ambiguous",
      "the second passage",
    );

    const id = await proposeLost(instance, lost.highlightId);

    await repaste(instance, "found-again", textHolding("the second passage"));
    assert.equal(highlightStatus(instance, lost.highlightId), "attached");

    const kept = JSON.stringify(
      instance.database.rows(
        ColumnsSchema,
        "select * from highlights where id = ?",
        lost.highlightId,
      ),
    );

    const answer = await instance.send("POST", `/api/proposals/${String(id)}/accept`);

    assert.deepEqual([answer.status, answer.body], [409, JSON.stringify({ error: "not-current" })]);
    assert.equal(
      JSON.stringify(
        instance.database.rows(
          ColumnsSchema,
          "select * from highlights where id = ?",
          lost.highlightId,
        ),
      ),
      kept,
    );
    assert.deepEqual(
      proposalRows(instance).map((row) => [row.id, row.state]),
      [[id, "open"]],
    );
    assert.deepEqual(await listedIds(instance, "all"), []);
    removeProposals(instance);
  });
});
