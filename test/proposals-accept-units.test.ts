import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { accept, linkVolume, mergeLines, seedVolume } from "./accept-fixtures.ts";
import { Instance } from "./instance.ts";
import { headsOf, seedProposal } from "./proposal-seed.ts";

describe("Accept on a Tag with more Items than one unit holds", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    instance.database.exec(
      "insert into tags (id, key, name) values (1, 'big', 'big'), (2, 'bigger', 'bigger'), (3, 'other', 'other')",
    );
    seedVolume(instance, { items: 230, from: 1 });
    linkVolume(instance, { tag: "big", items: 230, from: 1 });
    linkVolume(instance, { tag: "bigger", items: 40, from: 191 });
    linkVolume(instance, { tag: "other", items: 5, from: 1 });
    seedProposal(instance, "tag-merge", { fromTagId: 1, intoTagId: 2 }, { reason: "Same." });
    seedProposal(instance, "tag-merge", { fromTagId: 1, intoTagId: 3 }, { reason: "Other." });
  });

  afterAll(() => instance.close());

  it("moves all links over several units, keeps one link for an Item that had both, and counts the links moved", async () => {
    const answer = await accept(instance, 1);

    assert.deepEqual([answer.status, JSON.parse(answer.body)], [200, { state: "done" }]);
    assert.equal(instance.database.count("select count(*) as n from tags where key = 'big'"), 0);
    assert.equal(
      instance.database.count("select count(*) as n from item_tags where tag_id = 2"),
      230,
    );
    assert.equal(
      instance.database.count(
        "select count(*) as n from (select item_id from item_tags group by item_id having count(*) > 1 and sum(tag_id = 2) > 1)",
      ),
      0,
    );
    assert.deepEqual(await mergeLines(instance), ["big into bigger | 230 Items"]);
    assert.deepEqual(headsOf(instance), [[1, "accepted"]]);
    assert.equal(instance.database.count("select count(*) as n from merge_runs"), 0);
  });
});
