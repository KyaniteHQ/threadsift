import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it, vi } from "vitest";

import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { chargeOf, meteredGet } from "../src/features/x/core/x-api-metered.ts";
import { itemSpentOn, reserved, spentOn, utcDayOf } from "../src/features/x/core/x-api-spend.ts";
import { Instance } from "./instance.ts";
import { ROOT_ID, lookup, post } from "./x-api-fixtures.ts";

const QUOTED = "1900000000000000001";

const shown = (key: string, type: "photo" | "video" | "animated_gif") => ({
  media_key: key,
  type,
});

const answered = (status: number, text: string) => ({ kind: "answered", status, text }) as const;

describe("the X API spend counter keeps the counted spend of each UTC day and refuses a request that could pass the day's limit", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("reserves a worst case that fits the day's limit and refuses one that could pass it, leaving the day as it was", async () => {
    const { db } = instance.core;
    const day = "2026-11-02";

    assert.equal(await reserved(db, { day, worstMicros: 600_000, item: null }, 1_000_000), true);
    assert.equal(await reserved(db, { day, worstMicros: 400_001, item: null }, 1_000_000), false);
    assert.equal((await spentOn(db, day)).micros, 600_000);
    assert.equal(await reserved(db, { day, worstMicros: 400_000, item: null }, 1_000_000), true);
    assert.equal((await spentOn(db, day)).micros, 1_000_000);
  });

  it("lets only one of two reservations sent at once pass when both together pass the limit", async () => {
    const { db } = instance.core;
    const day = "2026-11-05";
    const both = await Promise.all(
      [1, 2].map(() => reserved(db, { day, worstMicros: 700_000, item: null }, 1_000_000)),
    );

    assert.deepEqual(
      both.toSorted((a, b) => Number(a) - Number(b)),
      [false, true],
    );
    assert.equal((await spentOn(db, day)).micros, 700_000);
  });

  it("sends a request only after its worst case was counted, and none that could pass the limit", async (t) => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2026, 10, 11, 12) });
    t.onTestFinished(() => {
      vi.useRealTimers();
    });

    const { db } = instance.core;
    const micros = 200_000;
    const spent = async () => (await spentOn(db, utcDayOf(Date.now()))).micros;
    const counted: Array<number> = [];
    const request = vi.fn<typeof fetch>(async () => {
      counted.push(await spent());

      return new Response(null, { status: 503 });
    });
    const sent = (dayLimitMicros: number) =>
      meteredGet(
        { db, dayLimitMicros, item: null, price: { kind: "flat", micros } },
        {
          request,
          origin: "https://api.test",
          path: "/2/usage",
          token: "synthetic",
          signal: AbortSignal.timeout(5000),
        },
      );

    const before = await spent();

    assert.equal(await sent(before + micros - 1), null);
    assert.equal(request.mock.calls.length, 0);
    assert.equal((await sent(before + micros))?.charge.micros, micros);
    assert.deepEqual([counted, await spent()], [[before + micros], before + micros]);
  });

  async function pastedItem(path: string): Promise<number> {
    const { item } = await instance.read("POST", "/api/v1/items", SavedItemResponseSchema, {
      url: `https://held.test/${path}`,
      page: { title: "Held", markdown: "Held page text." },
    });

    return item.id;
  }

  it("lets only one of two reservations of one Item sent at once pass when both together pass the Item's limit, and leaves the day with that one", async () => {
    const { db } = instance.core;
    const day = "2026-11-08";
    const item = { id: await pastedItem("x-api-race"), limitMicros: 100_000 };
    const both = await Promise.all(
      [1, 2].map(() => reserved(db, { day, worstMicros: 60_000, item }, 3_000_000)),
    );

    assert.deepEqual(
      both.toSorted((a, b) => Number(a) - Number(b)),
      [false, true],
    );
    assert.deepEqual(
      [await itemSpentOn(db, item.id, day), (await spentOn(db, day)).micros],
      [60_000, 60_000],
    );
  });
});

describe("what one X API request counts", () => {
  const lookupPrice = { kind: "resources", worst: { posts: 4, users: 4, media: 16 } } as const;
  const verifyPrice = { kind: "flat", micros: 200_000 } as const;
  const worst = { micros: 140_000, posts: 4, users: 4, media: 16 };

  it("counts nothing for a request that was never sent and for an answer X refused", () => {
    assert.deepEqual(
      [
        chargeOf(lookupPrice, { kind: "not-sent" }),
        chargeOf(lookupPrice, answered(429, "{}")),
        chargeOf(verifyPrice, answered(401, "{}")),
      ],
      [0, 0, 0].map(() => ({ micros: 0, posts: 0, users: 0, media: 0 })),
    );
  });

  it("keeps the worst case for a request with no answer, a server error and a 200 of an unknown shape", () => {
    assert.deepEqual(
      [
        chargeOf(lookupPrice, { kind: "unknown" }),
        chargeOf(lookupPrice, answered(503, '{"data":[]}')),
        chargeOf(lookupPrice, answered(200, '{"result":{"data":[{"id":"1"}]}}')),
        chargeOf(verifyPrice, answered(503, "")),
      ],
      [worst, worst, worst, { micros: 200_000, posts: 0, users: 0, media: 0 }],
    );
  });

  it("counts each picture, GIF and video of an answer once, beside its posts and users", () => {
    const root = { id: ROOT_ID, quotes: QUOTED, mediaKeys: ["3_1", "16_2"] };
    const text = JSON.stringify(
      lookup(post(root), {
        tweets: [post({ id: QUOTED, mediaKeys: ["3_1", "7_3"] })],
        media: [
          shown("3_1", "photo"),
          shown("16_2", "animated_gif"),
          shown("3_1", "photo"),
          shown("7_3", "video"),
        ],
      }),
    );

    assert.deepEqual(chargeOf(lookupPrice, answered(200, text)), {
      micros: 2 * 5000 + 10_000 + 3 * 5000,
      posts: 2,
      users: 1,
      media: 3,
    });
  });
});
