import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it, vi } from "vitest";

import { BatchResponseSchema } from "../src/core/contract/batch-wire.ts";
import { parseLink } from "../src/core/contract/links.ts";
import { resolveShortLink } from "../src/features/fetch/core/short-link-resolve.ts";
import { Instance } from "./instance.ts";
import { outsideServer } from "./outside-server.ts";
import { failedUnder, redditPost } from "./short-link-fixtures.ts";

const POST = redditPost("hops1");
const HOPS = ["https://t.co/hops", "https://bit.ly/hops", "https://tinyurl.com/hops"] as const;
const [SHORT] = HOPS;
const SHARE = "https://www.reddit.com/r/library/s/AbC123";
const DEAD_SHARE = "https://www.reddit.com/r/library/s/Gone12";
const NEXT: ReadonlyMap<string, string> = new Map([
  [HOPS[0], HOPS[1]],
  [HOPS[1], HOPS[2]],
  [HOPS[2], POST],
  [POST, "https://www.reddit.com/login"],
  ["https://t.co/share", SHARE],
  [SHARE, `${POST}?share_id=1`],
  [DEAD_SHARE, "https://www.reddit.com/r/library/"],
]);

describe("a short link that leads through other short links to a Reddit post", () => {
  let instance: Instance;
  let outside: Awaited<ReturnType<typeof outsideServer>>;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    outside = await outsideServer((url) => {
      const next = NEXT.get(url);

      return next === undefined
        ? new Response(null, { status: 404 })
        : new Response(null, { status: 302, headers: { location: next } });
    });
  });

  afterAll(async () => {
    await instance.close();
    await outside.stop();
  });

  it("resolves to the post itself and asks Reddit nothing", async () => {
    assert.deepEqual(await resolveShortLink(outside.network, SHORT, AbortSignal.timeout(10_000)), {
      kind: "resolved",
      address: POST,
    });
    assert.deepEqual(
      outside.asked.map(({ url }) => url),
      HOPS,
    );
  });

  it("resolves to the post also when a share link of Reddit is one of the steps", async () => {
    const resolved = await resolveShortLink(
      outside.network,
      "https://t.co/share",
      AbortSignal.timeout(10_000),
    );

    assert.ok(resolved.kind === "resolved");
    assert.equal(parseLink(resolved.address).normalizedUrl, parseLink(POST).normalizedUrl);
  });

  it("stays unresolved when a share link leads to no post and no comment", async () => {
    assert.deepEqual(
      await resolveShortLink(outside.network, DEAD_SHARE, AbortSignal.timeout(10_000)),
      { kind: "failed", fetched: { status: "unresolved" } },
    );
  });

  it("is resolved again in a batch when the library holds only the failed Item under it", async () => {
    vi.spyOn(instance.core.network, "get").mockImplementation(outside.network.get);

    const failed = await failedUnder(instance, SHORT);

    assert.ok(failed !== null);

    const answer = await instance.send("POST", "/api/items/batch", { links: [{ url: SHORT }] });

    assert.equal(answer.status, 200, answer.body);

    const { results } = BatchResponseSchema.parse(JSON.parse(answer.body));

    assert.deepEqual(
      results.map((result) => "item" in result && [result.item.id, result.item.normalizedUrl]),
      [[failed.item.id, parseLink(POST).normalizedUrl]],
    );
    await instance.settledItem(failed.item.id);
  });
});
