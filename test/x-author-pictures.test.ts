import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { Instance, SECRET_KEY } from "./instance.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { namedItem, pictured, picturesOf, quoting } from "./x-picture-fixtures.ts";

const idAt = (offset: number) => String(1_900_000_000_000_000_100n + BigInt(offset));

describe("the Daily check removes the picture of an author whose post X reports gone", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  const gone = (id: string) => appliedUnderLease(instance, [{ id, action: "delete" }], Date.now());

  it("removes the row and the stored picture of an author whose only post X reports gone, and keeps the others", async () => {
    const itemId = await namedItem(instance, idAt(0), quoting(idAt(0), idAt(-10)));
    const kept = await pictured(instance, itemId, "someone");

    await pictured(instance, itemId, "carol");
    assert.deepEqual(await gone(idAt(-10)), { kind: "applied", removed: 1, refreshed: 0 });

    assert.deepEqual(await picturesOf(instance, itemId), {
      rows: [["someone", kept, null]],
      files: [kept],
      routes: ["someone"],
      mediaRows: 1,
    });
  });
});
