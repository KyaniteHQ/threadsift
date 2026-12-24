import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { Instance } from "./instance.ts";
import {
  DIGEST,
  LINKED,
  hopThreadOf,
  toolsOf,
  hopLines,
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

  it("publishes a caller-sent Digest without a model call and without a hop", async () => {
    const { warnings, value: caller } = await warningsDuring(async () => {
      const { item } = await tools.paste(
        redditAddressOf("caller1"),
        hopThreadOf("caller1", { url: LINKED, selftext: "Some text." }),
        DIGEST,
      );

      return { id: item.id, settled: await instance.settledItem(item.id) };
    });

    assert.equal(caller.settled.digestTitle, DIGEST.title);
    assert.deepEqual(tools.aiTasks(caller.id), []);
    assert.deepEqual(hopLines(warnings), []);
  });
});
