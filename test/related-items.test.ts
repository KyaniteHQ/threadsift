import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { Instance, SECRET_KEY } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { pairsOf, seedPair } from "./related-fixtures.ts";

describe("an Item's Related Items are read through the API and leave with either Item", () => {
  let instance: Instance;
  let source: number;
  let first: number;
  let digestless: number;
  let gap: number;
  let fourth: number;
  let last: number;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    source = await paste(instance, "source", { title: "The source" });
    first = await paste(instance, "first", { title: "First Digest title" });
    digestless = await paste(instance, "digestless", {
      title: "-",
      pageTitle: "Fetched title",
      noDigest: true,
    });
    gap = await paste(instance, "gap", { title: "Third Digest title" });
    fourth = await paste(instance, "fourth", { title: "Fourth Digest title" });
    last = await paste(instance, "last", { title: "Last Digest title" });
    await paste(instance, "alone", { title: "Alone" });
    seedPair(instance, source, last, 4, "Reason of the last");
    seedPair(instance, source, first, 0, "Reason of the first");
    seedPair(instance, source, gap, 2, "Reason of the third");
    seedPair(instance, source, fourth, 3, "Reason of the fourth");
    seedPair(instance, source, digestless, 1, "Reason of the second");
  });

  afterAll(() => instance.close());

  const readRelated = async (id: number) => (await instance.detail(id)).related;

  it("answers up to 5 entries in position order, with the Digest title or else the fetched title", async () => {
    assert.deepEqual(
      (await readRelated(source)).map(({ id, title, source: from, reason }) => [
        id,
        title,
        from,
        reason,
      ]),
      [
        [first, "First Digest title", "article", "Reason of the first"],
        [digestless, "Fetched title", "article", "Reason of the second"],
        [gap, "Third Digest title", "article", "Reason of the third"],
        [fourth, "Fourth Digest title", "article", "Reason of the fourth"],
        [last, "Last Digest title", "article", "Reason of the last"],
      ],
    );
  });

  it("answers a link without its reason once that reason is outdated", async () => {
    const mark = (value: number) => {
      instance.database.exec(
        "update related_items set reason_outdated = ? where item_id = ? and related_id = ?",
        value,
        source,
        last,
      );
    };

    mark(1);
    assert.deepEqual((await readRelated(source)).map(({ id, reason }) => [id, reason]).slice(3), [
      [fourth, "Reason of the fourth"],
      [last, null],
    ]);
    mark(0);
  });

  it("removes a pair when either Item is deleted, and renumbers nothing", async () => {
    assert.equal((await instance.send("DELETE", `/api/v1/items/${String(gap)}`)).status, 204);
    assert.deepEqual(
      (await readRelated(source)).map(({ id }) => id),
      [first, digestless, fourth, last],
    );
    assert.deepEqual(
      pairsOf(instance, source).map(({ position }) => position),
      [0, 1, 3, 4],
    );
    assert.equal((await instance.send("DELETE", `/api/v1/items/${String(source)}`)).status, 204);
    assert.equal(instance.database.count("select count(*) as n from related_items"), 0);
  });
});
