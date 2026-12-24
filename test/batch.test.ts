import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import type { z } from "zod";

import { BatchInvalidSchema, BatchResponseSchema } from "../src/core/contract/batch-wire.ts";
import { ImportStateSchema } from "../src/core/contract/import-contract.ts";
import { calls } from "./fetchers/batch.mts";
import { Instance } from "./instance.ts";
import type { Json } from "./instance.ts";
import { DIGEST } from "./mcp-fixtures.ts";

const xLink = (id: number): string => `https://x.com/someone/status/${String(id)}`;

const placed = (result: z.infer<typeof BatchResponseSchema>["results"][number]): string =>
  "item" in result ? result.item.normalizedUrl : result.url;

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

  before(async () => {
    instance = await Instance.start({
      fetchers: new URL("./fetchers/batch.mts", import.meta.url).href,
    });
    await instance.setUp();
  });

  after(async () => {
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
      import: { name: "x-bookmarks", cursor: "3000000002" },
    };

    const first = BatchResponseSchema.parse(JSON.parse((await batch(body)).body));

    assert.deepEqual(first.results.map(placed), [
      "https://first.test/settled",
      "http://localhost/private",
      "https://x.com/i/status/3000000002",
    ]);
    assert.deepEqual(
      first.results.map((result) => result.outcome),
      ["added", "refused", "added"],
    );
    assert.deepEqual(first.import, body.import);

    for (const result of first.results) {
      if ("item" in result) {
        assert.equal(result.url, `/items/${String(result.item.id)}`);
        // oxlint-disable-next-line eslint/no-await-in-loop -- one settle after another keeps the poll light.
        await instance.settledItem(result.item.id);
      }
    }

    const itemsBefore = await instance.itemTotal();

    const repeated = {
      ...body,
      links: [
        { url: sent[0], digest: { ...DIGEST, summary: "Late digest.\nSecond line." } },
        ...body.links.slice(1),
      ],
    };

    const again = BatchResponseSchema.parse(JSON.parse((await batch(repeated)).body));

    assert.deepEqual(again.results.map(placed), first.results.map(placed));
    assert.deepEqual(
      again.results.map((result) => result.outcome),
      ["known", "refused", "known"],
    );

    const [firstItem] = first.results;

    assert.ok(firstItem && "item" in firstItem);
    await instance.settledItem(firstItem.item.id);
    assert.equal(calls.filter((url) => url === sent[0]).length, 1);
    assert.equal((await instance.detail(firstItem.item.id)).digest, null);
    for (const result of again.results) {
      if ("item" in result) assert.equal(result.item.status, "ready");
    }
    assert.equal(await instance.itemTotal(), itemsBefore);
  });

  it("reads the cursor back, and a call without import leaves it alone", async () => {
    const saved = await importOf("x-bookmarks");

    assert.equal(saved.state?.cursor, "3000000002");

    await batch({ links: [{ url: xLink(3_000_000_003) }] });

    assert.deepEqual(await importOf("x-bookmarks"), saved);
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
          import: { name: "x-bookmarks", cursor: "late" },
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
    assert.equal((await importOf("x-bookmarks")).state?.cursor, "3000000002");
  });
});
