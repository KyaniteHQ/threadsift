import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import { HighlightsPageResponseSchema } from "../src/core/contract/highlights-page-wire.ts";
import { PROPOSAL } from "../src/features/wiki/core/proposal-kinds.ts";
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

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  after(() => instance.close());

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

describe("a second Accept that lands between the two reads of an Accept of a lost-Highlight row", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  after(() => instance.close());

  it("makes that Accept answer 409 not-open, and the Proposal stays accepted", async (t) => {
    const lost = await keepLostHighlight(instance, "overtaken", "gone", "the fourth passage");
    const id = await proposeLost(instance, lost.highlightId);
    const { accept } = PROPOSAL["highlight-lost"];
    let overtaken = false;

    t.mock.method(
      PROPOSAL["highlight-lost"],
      "accept",
      async (...args: Parameters<typeof accept>) => {
        if (!overtaken) {
          overtaken = true;
          assert.equal(await accept(...args), "done");
        }

        return accept(...args);
      },
    );

    const answer = await instance.send("POST", `/api/proposals/${String(id)}/accept`);

    assert.deepEqual([answer.status, answer.body], [409, JSON.stringify({ error: "not-open" })]);
    assert.deepEqual(
      proposalRows(instance).map((row) => [row.id, row.state]),
      [[id, "accepted"]],
    );
    assert.equal(highlightStatus(instance, lost.highlightId), undefined);
  });
});

describe("deleting an Item that holds lost-Highlight rows", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  after(() => instance.close());

  it("removes its open and rejected rows, leaves the rows of other Items, and removes the rows of the last Item", async () => {
    const first = await keepLostHighlight(instance, "first", "gone", "the first passage");
    const second = await keepPassage(instance, first.itemId, "A long sentence that comes after");
    const other = await keepLostHighlight(instance, "other", "gone", "the other passage");

    instance.database.exec(
      "update highlights set status = 'gone', start = null where id = ?",
      second,
    );

    await proposeLost(instance, first.highlightId);
    await proposeLost(instance, second, "rejected");

    const kept = await proposeLost(instance, other.highlightId);

    assert.equal((await instance.send("DELETE", `/api/items/${String(first.itemId)}`)).status, 204);
    assert.deepEqual(
      proposalRows(instance).map(({ id }) => id),
      [kept],
    );

    assert.equal((await instance.send("DELETE", `/api/items/${String(other.itemId)}`)).status, 204);
    assert.deepEqual(proposalRows(instance), []);
  });
});
