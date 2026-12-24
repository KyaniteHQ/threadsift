import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { disagreementRows, pasteItems, proposeDisagreement } from "./disagreement-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { saveProvider } from "./library-fixtures.ts";

describe("deleting an Item that a disagreement row names", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    await pasteItems(
      instance,
      Array.from({ length: 5 }, () => ({ topic: "Reading" })),
    );
    proposeDisagreement(instance, [1, 2]);
    proposeDisagreement(instance, [2, 3]);
    await saveProvider(instance);
  });

  afterAll(() => instance.close());

  it("removes the rows that name either Item and leaves the other rows", async () => {
    assert.equal((await instance.send("DELETE", "/api/items/1")).status, 204);
    assert.deepEqual(
      disagreementRows(instance).map(({ from_item_id: from, into_item_id: into }) => [from, into]),
      [[2, 3]],
    );
    assert.equal((await instance.send("DELETE", "/api/items/3")).status, 204);
    assert.deepEqual(disagreementRows(instance), []);
  });
});
