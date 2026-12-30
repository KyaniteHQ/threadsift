import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { parseLink } from "../src/core/contract/links.ts";
import { openedLinks } from "../src/features/paste/core/open-link.ts";
import { redditEmbedAddress } from "../src/features/reddit/core/oembed-details.ts";
import { Instance } from "./instance.ts";
import { outsideServer } from "./outside-server.ts";
import { redditAddressOf } from "./reddit-fixtures.ts";

const POST = redditAddressOf("hops1");
const HOPS = ["https://t.co/hops", "https://bit.ly/hops", "https://tinyurl.com/hops"] as const;
const [SHORT] = HOPS;
const SHARE = "https://www.reddit.com/r/library/s/AbC123";
const DEAD_SHARE = "https://www.reddit.com/r/library/s/Gone12";
const FIRST_SHARE = "https://www.reddit.com/r/library/s/First1";
const NEXT: ReadonlyMap<string, string> = new Map([
  [HOPS[0], HOPS[1]],
  [HOPS[1], HOPS[2]],
  [HOPS[2], POST],
  [POST, "https://www.reddit.com/login"],
  ["https://t.co/share", SHARE],
  [SHARE, `${POST}?share_id=1`],
  [FIRST_SHARE, SHARE],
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
        ? new Response("The words of a page.")
        : new Response(null, { status: 302, headers: { location: next } });
    });
  });

  afterAll(async () => {
    await instance.close();
    await outside.stop();
  });

  const openingOf = async (short: string) =>
    (await openedLinks({ ...instance.core, network: outside.network }, [short], 10))(short);

  it("opens as the post itself, and asks Reddit only for its embed", async () => {
    assert.deepEqual(await openingOf(SHORT), { kind: "exists", address: POST });
    assert.deepEqual(
      outside.asked.map(({ url }) => url),
      [...HOPS, redditEmbedAddress(parseLink(POST).normalizedUrl)],
    );
  });

  it.for(["https://t.co/share", FIRST_SHARE])(
    "opens as the post through a share link, from %s",
    async (link) => {
      const opening = await openingOf(link);

      assert.ok(opening?.kind === "exists");
      assert.equal(parseLink(opening.address).normalizedUrl, parseLink(POST).normalizedUrl);
    },
  );

  it("stays unsaved when a share link leads to no post and no comment", async () => {
    assert.deepEqual(await openingOf(DEAD_SHARE), {
      kind: "unsaved",
      state: "unreached",
      address: DEAD_SHARE,
    });
  });
});
