import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { keepEach, pageAfter, pageOf } from "./highlights-page-fixtures.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { keepPassage, textHolding } from "./lost-highlight-fixtures.ts";

const tokens = (length: number) =>
  Array.from({ length }, (_, at) => `token${String(at).padStart(2, "0")}`);

describe("the Highlights page answers 50 entries and a cursor, and the 51st on a second page", () => {
  let instance: Instance;
  let itemId: number;
  const fifty = tokens(50);
  const fiftyFirst = "token50";

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    itemId = await paste(instance, "fifty", {
      title: "Fifty passages",
      postText: textHolding([...fifty, fiftyFirst].join(" ")),
    });
    await keepEach(instance, itemId, fifty);
  });

  afterAll(() => instance.close());

  it("answers 50 entries and a cursor, then the 51st, when the library holds 51", async () => {
    const last = await keepPassage(instance, itemId, fiftyFirst);
    const first = await pageOf(instance);

    assert.equal(first.entries.length, 50);
    assert.ok(first.next !== null);

    const second = await pageAfter(instance, first.next);

    assert.equal(first.entries[0]?.id, last);
    assert.equal(second.entries.length, 1);
    assert.equal(second.next, null);
  });
});
