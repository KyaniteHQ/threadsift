import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { accept, linkVolume, mergeLines, seedVolume, tagsOfItem } from "./accept-fixtures.ts";
import { Instance } from "./instance.ts";
import { headsOf, seedProposal } from "./proposal-seed.ts";
import { nextSweep } from "./weekly-claim-fixtures.ts";

describe("Accept on a Tag with more Items than one unit holds", () => {
  let instance: Instance;

  before(async () => {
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

  after(() => instance.close());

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

  it("gives the surviving Tag the place the merged-away Tag had among an Item's Tags", () => {
    assert.equal(tagsOfItem(instance, 100_001), JSON.stringify(["bigger", "other"]));
  });
});

describe("the sweep finishes a merge that a request left open", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();
    instance.database.exec(
      "insert into tags (id, key, name) values (1, 'ml', 'ml'), (2, 'machine learning', 'machine learning')",
    );
    seedVolume(instance, { items: 150, from: 1 });
    linkVolume(instance, { tag: "ml", items: 150, from: 1 });
    seedProposal(
      instance,
      "tag-merge",
      { fromTagId: 1, intoTagId: 2 },
      {
        id: 7,
        reason: "Same.",
        state: "applying",
        run: { cursor: 100_100, moved: 100, revision: 1 },
      },
    );
    instance.database.exec(
      "insert into pins (kind, from_key, from_name, into_tag_id, created_at) values ('tag-merge', 'ml', 'ml', 2, 1)",
    );
    instance.database.exec(
      "update item_tags set tag_id = 2 where item_id <= 100100 and tag_id = 1",
    );
  });

  after(() => instance.close());

  it("finishes a merge whose first 100 links moved, counts only the links that moved after an Item was deleted, and writes the Log line once", async () => {
    assert.equal((await instance.send("DELETE", "/api/items/100150")).status, 204);
    await nextSweep(instance);

    assert.equal(instance.database.count("select count(*) as n from tags where key = 'ml'"), 0);
    assert.equal(
      instance.database.count("select count(*) as n from item_tags where tag_id = 2"),
      149,
    );
    assert.deepEqual(await mergeLines(instance), ["ml into machine learning | 149 Items"]);
    assert.deepEqual(headsOf(instance), [[7, "accepted"]]);
    assert.equal(instance.database.count("select count(*) as n from merge_runs"), 0);
  });
});

describe("an Accept that ends on the last unit of a request answers 200", () => {
  const ITEMS = 5000;
  let instance: Instance;

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();
    instance.database.exec(
      "insert into tags (id, key, name) values (1, 'big', 'big'), (2, 'bigger', 'bigger')",
    );
    seedVolume(instance, { items: ITEMS, from: 1 });
    linkVolume(instance, { tag: "big", items: ITEMS, from: 1 });
    seedProposal(instance, "tag-merge", { fromTagId: 1, intoTagId: 2 }, { id: 1, reason: "Same." });
  });

  after(() => instance.close());

  it("moves 5,000 Items in exactly 50 units and answers done", async () => {
    const answer = await accept(instance, 1);

    assert.deepEqual([answer.status, JSON.parse(answer.body)], [200, { state: "done" }]);
    assert.deepEqual(headsOf(instance), [[1, "accepted"]]);
    assert.equal(
      instance.database.count("select count(*) as n from item_tags where tag_id = 2"),
      ITEMS,
    );
  });
});
