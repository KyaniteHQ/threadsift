import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import { CreatedTokenResponseSchema } from "../src/core/contract/access-wire.ts";
import { ProposalPageSchema } from "../src/core/contract/proposal-contract.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { mergesOf } from "./lost-highlight-fixtures.ts";
import { seedDeclined, seedProposal } from "./proposal-seed.ts";
import type { SeedState } from "./proposal-seed.ts";
import { proposeTopics } from "./topic-accept-fixtures.ts";

const TagSchema = z.object({ id: z.number(), name: z.string() });

const StateSchema = z.object({ state: z.string() });

function tagIds(instance: Instance): ReadonlyMap<string, number> {
  return new Map(
    instance.database
      .rows(TagSchema, "select id, name from tags")
      .map(({ id, name }) => [name, id]),
  );
}

function seedMerge(
  instance: Instance,
  [from, into]: readonly [number, number],
  state: SeedState,
  reason: string,
): void {
  seedProposal(instance, "tag-merge", { fromTagId: from, intoTagId: into }, { reason, state });
}

const states = (instance: Instance) =>
  instance.database
    .rows(StateSchema, "select state from proposals order by id")
    .map(({ state }) => state);

describe("the Proposals routes", () => {
  let instance: Instance;
  let token: string;
  let ids: ReadonlyMap<string, number>;

  const id = (name: string): number => {
    const found = ids.get(name);

    assert.ok(found !== undefined, name);

    return found;
  };

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();
    await paste(instance, "one", { title: "One", tags: ["machine learning", "ml", "llm"] });
    await paste(instance, "two", {
      title: "Two",
      topic: "Readings",
      tags: ["machine learning", "llm", "llms"],
    });
    ids = tagIds(instance);
    ({ value: token } = await instance.read("POST", "/api/tokens", CreatedTokenResponseSchema, {
      name: "proposals",
    }));
  });

  after(() => instance.close());

  it("answers an empty list to the owner, and 401 signed out", async () => {
    const owner = await instance.read("GET", "/api/proposals", ProposalPageSchema);
    const signedOut = await instance.fetch("/api/proposals");

    assert.deepEqual(owner, { proposals: [], checkedAt: null, provider: false, next: null });
    assert.equal(signedOut.status, 401);
  });

  it("lists open rows newest first with live Item counts and none that are decided", async () => {
    seedMerge(instance, [id("ml"), id("machine learning")], "open", "Short form of the name.");
    seedMerge(instance, [id("llms"), id("llm")], "open", "Plural of the same word.");
    seedDeclined(instance, "tag-merge", [id("llm"), id("ml")]);
    seedMerge(instance, [id("llms"), id("ml")], "rejected", "Not the same.");

    const page = await instance.read("GET", "/api/proposals", ProposalPageSchema);

    const agent = await instance.sendWithToken(token, "GET", "/api/proposals");
    assert.equal(agent.status, 200);
    assert.equal(agent.body, JSON.stringify(page));

    assert.deepEqual(
      mergesOf(page).map(({ from, into, reason, state, kind }) => ({
        from: `${from.name}:${String(from.items)}`,
        into: `${into.name}:${String(into.items)}`,
        reason,
        state,
        kind,
      })),
      [
        {
          from: "llms:1",
          into: "llm:2",
          reason: "Plural of the same word.",
          state: "open",
          kind: "tag-merge",
        },
        {
          from: "ml:1",
          into: "machine learning:2",
          reason: "Short form of the name.",
          state: "open",
          kind: "tag-merge",
        },
      ],
    );
  });

  it("pages by the last id and refuses a malformed cursor", async () => {
    const first = await instance.read("GET", "/api/proposals", ProposalPageSchema);
    const [newest] = first.proposals;

    assert.ok(newest !== undefined);

    const second = await instance.read(
      "GET",
      `/api/proposals?cursor=${String(newest.id)}`,
      ProposalPageSchema,
    );

    assert.equal(second.proposals.length, first.proposals.length - 1);

    const answers = await Promise.all(
      ["", "x", "-1", "1.5", "0", "0016", "12345678901234567", "9007199254740993"].map(
        async (cursor) => ({
          cursor,
          status: (await instance.send("GET", `/api/proposals?cursor=${cursor}`)).status,
        }),
      ),
    );

    assert.deepEqual(
      answers.filter(({ status }) => status !== 400),
      [],
    );
  });

  it("refuses a token and a signed-out call a Reject, and reports an unknown id", async () => {
    const [newest] = (await instance.read("GET", "/api/proposals", ProposalPageSchema)).proposals;

    assert.ok(newest !== undefined);

    const path = `/api/proposals/${String(newest.id)}/reject`;
    const agent = await instance.sendWithToken(token, "POST", path);
    const signedOut = await instance.fetch(path, { method: "POST" });

    assert.deepEqual([agent.status, signedOut.status], [403, 401]);
    assert.equal((await instance.send("POST", "/api/proposals/999999/reject")).status, 404);
    assert.deepEqual(states(instance), ["open", "open", "rejected"]);
  });

  it("rejects each open merge once, answers 409 not-open after, and lists neither decided row", async () => {
    const [tag] = (await instance.read("GET", "/api/proposals", ProposalPageSchema)).proposals;
    assert.ok(tag?.kind === "tag-merge");
    const topic = proposeTopics(instance, ["Reading", "Readings"]);

    const rejectOnce = async (proposalId: number) => {
      const path = `/api/proposals/${String(proposalId)}/reject`;
      const first = await instance.send("POST", path);
      const second = await instance.send("POST", path);

      assert.deepEqual([first.status, first.body], [200, JSON.stringify({ state: "rejected" })]);
      assert.deepEqual([second.status, second.body], [409, JSON.stringify({ error: "not-open" })]);
    };

    await rejectOnce(topic);
    await rejectOnce(tag.id);
    assert.deepEqual(states(instance), ["open", "rejected", "rejected", "rejected"]);

    const page = await instance.read("GET", "/api/proposals", ProposalPageSchema);

    assert.deepEqual(
      page.proposals.map(({ kind }) => kind),
      ["tag-merge"],
    );
    assert.equal((await instance.send("POST", "/api/proposals/abc/reject")).status, 400);
  });

  it("leaves rows alone when an Item is deleted, with the counts shrinking live", async () => {
    const unchanged = states(instance);
    const [only] = mergesOf(await instance.read("GET", "/api/proposals", ProposalPageSchema));

    assert.ok(only !== undefined);

    const items = instance.database.rows(
      z.object({ id: z.number() }),
      "select item_id as id from item_tags where tag_id = ? order by item_id",
      only.into.id,
    );

    const [gone] = items;

    assert.ok(gone !== undefined);
    assert.equal((await instance.send("DELETE", `/api/items/${String(gone.id)}`)).status, 204);
    assert.deepEqual(states(instance), unchanged);

    const [shrunk] = mergesOf(await instance.read("GET", "/api/proposals", ProposalPageSchema));

    assert.equal(shrunk?.into.items, only.into.items - 1);
  });
});

describe("the Proposals list is paged at 50 rows", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();
    instance.database.exec(
      "with recursive n(i) as (select 1 union all select i + 1 from n where i < 102) insert into tags (key, name) select 'p' || i, 'P' || i from n",
    );
    instance.database.exec(
      "insert into proposals (id, kind, reason, state, created_at) select (id + 1) / 2, 'tag-merge', 'The same concept.', 'open', id from tags where id % 2 = 1",
    );
    instance.database.exec(
      "insert into tag_merge_proposals (proposal_id, kind, from_tag_id, into_tag_id) select (id + 1) / 2, 'tag-merge', id, id + 1 from tags where id % 2 = 1",
    );
  });

  after(() => instance.close());

  it("sends 50 rows and the id of the last one, then the row left and no cursor", async () => {
    const first = await instance.read("GET", "/api/proposals", ProposalPageSchema);
    const last = first.proposals.at(-1);

    assert.equal(first.proposals.length, 50);
    const cursor = String(last?.id);

    assert.equal(first.next, cursor);

    const second = await instance.read(
      "GET",
      `/api/proposals?cursor=${cursor}`,
      ProposalPageSchema,
    );

    assert.deepEqual([second.proposals.length, second.next], [1, null]);
    assert.deepEqual(
      [...first.proposals, ...second.proposals].map(({ id }) => id),
      Array.from({ length: 51 }, (_, at) => 51 - at),
    );
  });
});
