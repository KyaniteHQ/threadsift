import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { BatchInvalidSchema, BatchResponseSchema } from "../src/core/contract/batch-wire.ts";
import { ImportStateSchema } from "../src/core/contract/import-contract.ts";
import { outcomesOf, storedItems } from "./batch-fixtures.ts";
import { atClock } from "./clock-fixtures.ts";
import { calls } from "./fetchers/batch.mts";
import { Instance } from "./instance.ts";
import type { Json } from "./instance.ts";
import { DIGEST } from "./mcp-fixtures.ts";

const MANY = 60;

const pageOf = (at: number): string => `https://first.test/many/${String(at)}`;

const xLink = (id: number): string => `https://x.com/someone/status/${String(id)}`;

describe("a routine saves many links in one call and keeps a cursor on the Instance", () => {
  let instance: Instance;

  const batch = (body: Json, headers: Readonly<Record<string, string>> = {}) =>
    instance.send("POST", "/api/items/batch", body, headers);

  const importOf = async (name: string) => {
    const answer = await instance.send("GET", `/api/imports/${name}`);

    return {
      status: answer.status,
      state: answer.status === 200 ? ImportStateSchema.parse(JSON.parse(answer.body)) : null,
    };
  };

  const savedAll = async (links: ReadonlyArray<{ readonly url: string; readonly digest?: Json }>) =>
    outcomesOf(await batch({ links: [...links] }));

  const moved = async (write: Readonly<Record<string, Json>>) => {
    const answer = await batch({
      links: [{ url: xLink(3_000_000_002) }],
      import: { name: "guarded", ...write },
    });

    return BatchResponseSchema.parse(JSON.parse(answer.body)).import?.cursor;
  };
  const updatedAt = async () => {
    const { state } = await importOf("guarded");

    assert.ok(state !== null);

    return state.updatedAt;
  };

  beforeAll(async () => {
    instance = await Instance.start({
      fetchers: new URL("./fetchers/batch.mts", import.meta.url).href,
    });
    await instance.setUp();
  });

  afterAll(async () => {
    try {
      await instance.close();
    } finally {
      calls.length = 0;
    }
  });

  it("answers each link in the order sent, and answers known, with no refresh, for the repeat of a settled call", async () => {
    const sent = [
      "https://first.test/settled",
      "http://localhost/private",
      xLink(3_000_000_002),
    ] as const;

    const body = {
      links: sent.map((url) => ({ url })),
      import: { name: "saved-list", cursor: "3000000002" },
    };

    const first = BatchResponseSchema.parse(JSON.parse((await batch(body)).body));

    assert.deepEqual(first, {
      results: [{ outcome: "added" }, { outcome: "refused" }, { outcome: "added" }],
      import: { cursor: "3000000002" },
    });

    const items = storedItems(instance);
    const [firstItem] = items;

    assert.ok(firstItem !== undefined);
    assert.deepEqual(
      items.map(({ url }) => url),
      ["https://first.test/settled", "https://x.com/i/status/3000000002"],
    );

    for (const { id } of items) await instance.settledItem(id);

    const repeated = {
      ...body,
      links: [
        { url: sent[0], digest: { ...DIGEST, summary: "Late digest.\nSecond line." } },
        ...body.links.slice(1),
      ],
    };

    assert.deepEqual(outcomesOf(await batch(repeated)), ["known", "refused", "known"]);

    for (const { id } of items) assert.equal((await instance.detail(id)).status, "ready");

    assert.equal(calls.filter((url) => url === sent[0]).length, 1);
    assert.equal((await instance.detail(firstItem.id)).digest, null);
    assert.deepEqual(storedItems(instance), items);
  });

  it("saves each new link of a long batch once, with its own Digest, and answers each link of a mixed one in its place", async () => {
    const last = storedItems(instance).at(-1)?.id;
    const added = await savedAll(
      Array.from({ length: MANY }, (_, at) => ({
        url: pageOf(at),
        digest: { ...DIGEST, summary: `Summary ${String(at)}` },
      })),
    );
    const items = storedItems(instance, last);
    const pages = Array.from({ length: MANY }, (_, at) => pageOf(at));

    assert.deepEqual(
      added,
      pages.map(() => "added"),
    );
    assert.deepEqual(
      items.map(({ url }) => url),
      pages,
    );

    for (const [at, { id }] of items.entries()) {
      await instance.settledItem(id);
      assert.equal((await instance.detail(id)).digest?.summary, `Summary ${String(at)}`);
    }

    const known = pages.map((url) => [url, "known"] as const);
    const fresh = pageOf(MANY);
    const mixed = [
      ...known.slice(0, 55),
      ["http://localhost/private", "refused"] as const,
      ...known.slice(10, 12),
      [fresh, "added"] as const,
      [fresh, "known"] as const,
      ...known.slice(0, 1),
    ];

    assert.deepEqual(
      await savedAll(mixed.map(([url]) => ({ url }))),
      mixed.map(([, outcome]) => outcome),
    );
    assert.deepEqual(
      storedItems(instance, items.at(-1)?.id).map(({ url }) => url),
      [fresh],
    );
  });

  it("moves a cursor only from the value and the time its writer read", async () => {
    assert.equal(await moved({ cursor: "1", previous: null }), "1");
    assert.equal(await moved({ cursor: "late", previous: null }), "1");

    const read = await updatedAt();

    await atClock(
      () => read,
      async () => {
        assert.equal(await moved({ cursor: "2", previous: "1", previousUpdatedAt: read }), "2");
      },
    );
    assert.ok((await updatedAt()) > read, "two writes at the same moment have two times");
    assert.equal(await moved({ cursor: "late", previous: "2", previousUpdatedAt: read }), "2");
    assert.equal(
      await moved({ cursor: "late", previous: "1", previousUpdatedAt: await updatedAt() }),
      "2",
    );
  });

  it("reads the cursor back, and a call without import leaves it alone", async () => {
    const state = await importOf("saved-list");

    assert.equal(state.state?.cursor, "3000000002");

    await batch({ links: [{ url: xLink(3_000_000_003) }] });

    assert.deepEqual(await importOf("saved-list"), state);
    assert.equal((await importOf("never-called")).status, 404);
  });

  it("answers 400 with the entry's index and saves nothing, moving no cursor, when one entry is invalid", async () => {
    const itemsBefore = await instance.itemTotal();

    const bad = [
      { url: "not a link" },
      { url: xLink(3_000_000_006), content: ["{}"] },
      { url: xLink(3_000_000_006), fill: true },
    ];

    const answers = await Promise.all(
      bad.map((entry) =>
        batch({
          links: [{ url: xLink(3_000_000_007) }, entry],
          import: { name: "saved-list", cursor: "late" },
        }),
      ),
    );

    for (const answer of answers) {
      assert.equal(answer.status, 400);
      const refusal = BatchInvalidSchema.parse(JSON.parse(answer.body));
      assert.match(refusal.error, /^links\.1/u);
      assert.equal(refusal.field, 1);
    }

    assert.equal(await instance.itemTotal(), itemsBefore);
    assert.equal((await importOf("saved-list")).state?.cursor, "3000000002");
  });
});
