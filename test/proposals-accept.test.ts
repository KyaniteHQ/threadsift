import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { CreatedTokenResponseSchema } from "../src/core/contract/access-wire.ts";
import { ProposalPageSchema } from "../src/core/contract/proposal-contract.ts";
import { accept, mergeLines, propose, tagId, tagNames, tagsOfItem } from "./accept-fixtures.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { headsOf, removeProposals } from "./proposal-seed.ts";

const PinSchema = z.object({
  from_key: z.string(),
  from_name: z.string(),
  into_tag_id: z.number(),
});

describe("Accept merges a Tag into another and a Pin keeps it merged", () => {
  let instance: Instance;
  let token: string;
  let one: number;
  let two: number;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    one = await paste(instance, "one", { title: "One", tags: ["machine learning", "ml"] });
    two = await paste(instance, "two", { title: "Two", tags: ["ml", "ai", "ML"] });
    await paste(instance, "three", { title: "Three", tags: ["machine learning"] });
    ({ value: token } = await instance.read("POST", "/api/tokens", CreatedTokenResponseSchema, {
      name: "accept",
      scopes: ["read", "add"],
    }));
  });

  afterAll(() => instance.close());

  it("refuses an agent token and a signed-out caller, and answers 404 for an unknown id", async () => {
    const id = propose(instance, ["ml", "machine learning"]);

    const agent = await instance.sendWithToken(
      token,
      "POST",
      `/api/proposals/${String(id)}/accept`,
    );

    const signedOut = await instance.fetch(`/api/proposals/${String(id)}/accept`, {
      method: "POST",
    });

    assert.deepEqual([agent.status, signedOut.status], [403, 401]);
    assert.equal((await accept(instance, 9999)).status, 404);
    assert.equal((await instance.send("POST", "/api/proposals/abc/accept")).status, 400);
    assert.equal(instance.database.count("select count(*) as n from pins"), 0);
    removeProposals(instance);
  });

  it("answers not-open for a decided row and merge-busy while another merge runs, and lists the row being applied", async () => {
    const rejected = propose(instance, ["ml", "ai"], "rejected");
    const busy = propose(instance, ["ai", "machine learning"], "applying");
    const open = propose(instance, ["ml", "machine learning"]);

    const first = await accept(instance, rejected);
    const second = await accept(instance, open);
    const page = await instance.read("GET", "/api/proposals", ProposalPageSchema);

    assert.deepEqual([first.status, JSON.parse(first.body)], [409, { error: "not-open" }]);
    assert.deepEqual([second.status, JSON.parse(second.body)], [409, { error: "merge-busy" }]);
    assert.deepEqual(
      page.proposals.map(({ id, state }) => [id, state]),
      [
        [open, "open"],
        [busy, "applying"],
      ],
    );
    removeProposals(instance);
  });

  it("moves every link, drops the Tag, keeps a Pin and writes one merge line", async () => {
    const id = propose(instance, ["ml", "machine learning"]);
    const earlier = instance.database.catalogVersion();

    const answer = await accept(instance, id);

    assert.deepEqual([answer.status, JSON.parse(answer.body)], [200, { state: "done" }]);
    assert.deepEqual(tagNames(instance), ["machine learning", "ai"]);
    assert.equal(tagsOfItem(instance, one), JSON.stringify(["machine learning"]));
    assert.equal(tagsOfItem(instance, two), JSON.stringify(["machine learning", "ai"]));
    assert.equal(
      instance.database.count(
        "select count(*) as n from item_tags where tag_id = ?",
        tagId(instance, "machine learning"),
      ),
      3,
    );
    assert.equal(instance.database.catalogVersion(), earlier + 1);
    assert.deepEqual(await mergeLines(instance), ["ml into machine learning | 2 Items"]);
    assert.deepEqual(headsOf(instance), [[id, "accepted"]]);
    assert.equal(instance.database.count("select count(*) as n from merge_runs"), 0);

    assert.deepEqual(
      instance.database.rows(PinSchema, "select from_key, from_name, into_tag_id from pins"),
      [{ from_key: "ml", from_name: "ml", into_tag_id: tagId(instance, "machine learning") }],
    );
  });

  it("links a caller-sent Digest that names the merged-away Tag in another spelling to the survivor", async () => {
    const later = await paste(instance, "later", { title: "Later", tags: ["ML", "ai"] });

    assert.deepEqual(tagNames(instance), ["machine learning", "ai"]);
    assert.equal(tagsOfItem(instance, later), JSON.stringify(["machine learning", "ai"]));
    assert.equal(
      instance.database.count(
        "select count(*) as n from item_tags where item_id = ? and tag_id = ?",
        later,
        tagId(instance, "machine learning"),
      ),
      1,
    );
  });
});
