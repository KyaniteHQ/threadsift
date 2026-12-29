import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { Instance, signedInInstance } from "./instance.ts";
import type { Json } from "./instance.ts";
import { saveProvider, until } from "./library-fixtures.ts";
import {
  DIGEST,
  LINKED,
  hopThreadOf,
  toolsOf,
  hopResults,
  seedGithubCooldown,
  warningsDuring,
} from "./one-hop-fixtures.ts";
import { redditAddressOf } from "./reader-thread-fixtures.ts";

describe("a Reddit post that links to a page stores one candidate link for the Digest", () => {
  let instance: Instance;
  let tools: ReturnType<typeof toolsOf>;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    tools = toolsOf(instance);
  });

  afterAll(() => instance.close());

  it("takes the target of a link post", async () => {
    assert.equal(
      await tools.stored("link1", {
        url: "https://example.com/guides/backing-up",
        selftext: "https://other.example.net/x",
      }),
      "https://example.com/guides/backing-up",
    );
  });

  it("skips Reddit, X, video, Reddit media, refused and relative links and images, and takes the next valid one", async () => {
    const selftext = [
      "https://www.reddit.com/r/links/comments/zz/other/",
      "https://x.com/someone/status/1234567890",
      "https://youtu.be/dQw4w9WgXcQ",
      "https://i.redd.it/picture.png",
      "http://localhost:3000/admin",
      "![diagram](https://images.example.org/diagram.png)",
      "[relative](/docs/guide)",
      "ftp://files.example.org/archive",
      "https://good.example.com/page",
    ].join("\n\n");

    assert.equal(await tools.stored("skip1", { selftext }), "https://good.example.com/page");
  });

  it("drops credentials from the stored link", async () => {
    assert.equal(
      await tools.stored("creds1", { url: "https://user:secret@example.com/private" }),
      "https://example.com/private",
    );
  });
});

it("publishes a caller-sent Digest without a model call and without a hop", async (t) => {
  const instance = await signedInInstance();
  t.onTestFinished(() => instance.close());
  const tools = toolsOf(instance);
  const linking = (id: string, digest: Json = null) =>
    tools.paste(redditAddressOf(id), hopThreadOf(id, { url: LINKED, selftext: "Text." }), digest);

  seedGithubCooldown(instance);
  await saveProvider(instance);

  const { value: hops } = await warningsDuring(async (seen) => {
    const { item } = await linking("caller1", DIGEST);
    const settled = await instance.settledItem(item.id);

    assert.equal(settled.digestTitle, DIGEST.title);
    assert.deepEqual(tools.aiTasks(item.id), []);
    assert.deepEqual(hopResults(seen), []);
    await linking("alone1");

    return until(
      "the Digest of a post sent alone follows its link",
      () => hopResults(seen),
      (results) => results.length > 0,
    );
  });

  assert.equal(hops[0], "waiting");
});
