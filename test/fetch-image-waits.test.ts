import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { z } from "zod";

import { scanMarkdown } from "../src/core/kernel/markdown-images.ts";
import type { Network } from "../src/core/kernel/network.ts";
import { settledFetch } from "../src/features/item/core/fetch-content.ts";
import { fetchJob } from "./fetch-job-fixture.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { ARTICLE } from "./reading-fixtures.ts";

const PICTURES = "![a](https://pictures.invalid/a.png) ![b](https://pictures.invalid/b.png)";

describe("a fetched article whose pictures are slow", () => {
  let instance: Instance;
  let itemId: number;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    itemId = await paste(instance, "slow", { title: "Slow", noDigest: true });
  });

  afterAll(() => instance.close());

  const settled = async (postText: string, get: Network["get"], deadline: AbortSignal) => {
    const { core } = instance;
    const { network } = core;

    const { writes } = await settledFetch(
      { ...core, network: { ...network, get } },
      fetchJob(instance, itemId, ARTICLE.url),
      {
        status: "ok",
        found: {
          title: "Slow",
          author: null,
          community: null,
          content: { ...ARTICLE, postText, images: scanMarkdown(postText, false).images },
        },
      },
      deadline,
      null,
    );

    const [first, ...rest] = writes;

    assert.ok(first !== undefined);
    await core.db.batch([first, ...rest]);
  };

  it("gives up every picture that is still loading when the time of the fetch is over", async () => {
    const fetchTime = new AbortController();
    const stopped: Array<string> = [];
    const stoppedAtOnce: Array<string> = [];
    const get = vi.fn<Network["get"]>(
      (url, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener("abort", () => {
            stopped.push(url);
            reject(new Error("aborted"));
          });

          if (get.mock.calls.length === 2) {
            fetchTime.abort();
            stoppedAtOnce.push(...stopped);
          }
        }),
    );

    await settled(PICTURES, get, fetchTime.signal);

    assert.equal(stoppedAtOnce.length, 2);

    assert.deepEqual(
      instance.database.rows(
        z.object({ outcome: z.string(), reason: z.string() }),
        "select outcome, reason from media where item_id = ?",
        itemId,
      ),
      Array.from({ length: 2 }, () => ({ outcome: "failed", reason: "timeout" })),
    );
  });
});
