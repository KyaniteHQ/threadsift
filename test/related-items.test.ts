import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { Instance, SECRET_KEY } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { pairsOf, seedPair } from "./related-fixtures.ts";

function refused(
  instance: Instance,
  constraint: RegExp,
  query: string,
  ...params: ReadonlyArray<string | number>
): void {
  assert.throws(() => {
    instance.database.exec(query, ...params);
  }, constraint);
}

describe("an Item's Related Items are read through the API and leave with either Item", () => {
  let instance: Instance;
  let source: number;
  let first: number;
  let digestless: number;
  let gap: number;
  let fourth: number;
  let last: number;
  let alone: number;

  before(async () => {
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
    alone = await paste(instance, "alone", { title: "Alone" });
    seedPair(instance, source, last, 4, "Reason of the last");
    seedPair(instance, source, first, 0, "Reason of the first");
    seedPair(instance, source, gap, 2, "Reason of the third");
    seedPair(instance, source, fourth, 3, "Reason of the fourth");
    seedPair(instance, source, digestless, 1, "Reason of the second");
  });

  after(() => instance.close());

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

  it("answers an empty list for an Item with none, and does not list the pick in the other Item's Reader", async () => {
    assert.deepEqual(await readRelated(alone), []);
    assert.deepEqual(await readRelated(first), []);
  });

  it("removes a pair when either Item is deleted, and renumbers nothing", async () => {
    assert.equal((await instance.send("DELETE", `/api/items/${String(gap)}`)).status, 204);
    assert.deepEqual(
      (await readRelated(source)).map(({ id }) => id),
      [first, digestless, fourth, last],
    );
    assert.deepEqual(
      pairsOf(instance, source).map(({ position }) => position),
      [0, 1, 3, 4],
    );
    assert.equal((await instance.send("DELETE", `/api/items/${String(source)}`)).status, 204);
    assert.equal(instance.database.count("select count(*) as n from related_items"), 0);
  });

  it("gives an Item a new revision when its pick is stored, when a related Item gets another title and when a related Item is deleted", async () => {
    const linking = await paste(instance, "linking", { title: "Linking" });
    const renamed = await paste(instance, "renamed", { title: "Before the rename" });
    const deleted = await paste(instance, "deleted", { title: "Deleted" });
    const revision = async () => (await instance.detail(linking)).revision;
    const start = await revision();

    seedPair(instance, linking, renamed, 0, "Reason of the renamed");
    seedPair(instance, linking, deleted, 1, "Reason of the deleted");

    const picked = await revision();

    await paste(instance, "renamed", { title: "After the rename" });

    const retitled = await revision();

    assert.equal((await instance.send("DELETE", `/api/items/${String(deleted)}`)).status, 204);
    assert.ok(picked > start);
    assert.ok(retitled > picked);
    assert.ok((await revision()) > retitled);
  });
});

describe("the related_items table refuses a row that contradicts itself", () => {
  let instance: Instance;
  let a: number;
  let b: number;
  let c: number;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    a = await paste(instance, "a", { title: "A" });
    b = await paste(instance, "b", { title: "B" });
    c = await paste(instance, "c", { title: "C" });
    seedPair(instance, a, b, 0, "A reason");
  });

  after(() => instance.close());

  const insert =
    "insert into related_items (item_id, related_id, position, reason) values (?, ?, ?, ?)";

  it("refuses a repeated pair, an Item paired with itself and a duplicate position", () => {
    refused(instance, /UNIQUE constraint failed/u, insert, a, b, 1, "Again");
    refused(instance, /CHECK constraint failed/u, insert, a, a, 1, "Itself");
    refused(instance, /UNIQUE constraint failed/u, insert, a, c, 0, "Same position");
  });

  it("refuses a position outside 0 to 4, an empty reason and an unknown Item", () => {
    refused(instance, /CHECK constraint failed/u, insert, a, c, 5, "Too far");
    refused(instance, /CHECK constraint failed/u, insert, a, c, -1, "Too early");
    refused(instance, /CHECK constraint failed/u, insert, a, c, 1, "");
    refused(instance, /FOREIGN KEY constraint failed/u, insert, a, 9999, 1, "Unknown");
  });
});
