import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { parseLink } from "../src/core/contract/links.ts";
import { DAY_MS } from "../src/core/contract/time-units.ts";
import { Instance } from "./instance.ts";
import {
  aliasRow,
  aliasesAt,
  fetchJobsOf,
  fetchesAt,
  redditPost,
  repasted,
  resolvedTo,
  stagedStaleAlias,
} from "./short-link-fixtures.ts";

describe("a short link whose alias ends at a Reddit share link is resolved again, and its Link-only Item follows it to the post", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    instance.database.exec(
      `create trigger held_fetch after insert on jobs when new.kind = 'fetch'
        begin update jobs set next_attempt_at = ${String(Date.now() + DAY_MS)} where id = new.id; end`,
    );
  });

  afterAll(() => instance.close());

  const MOVES = [
    { existing: "refresh", address: redditPost("movesrefresh"), kind: "reddit-post", fetches: 1 },
  ] as const;

  MOVES.forEach(({ existing, address, kind, fetches }) => {
    it(`moves the Item to the ${kind} a ${existing} Paste resolves to, closes the fetch job still open at the share link, and queues ${String(fetches)} fetch at the new address`, async () => {
      const short = `https://t.co/moves${existing}`;
      const stale = await stagedStaleAlias(instance, short);

      instance.database.exec(
        "update jobs set state = 'queued', next_attempt_at = ? where item_id = ?",
        Date.now() + DAY_MS,
        stale.id,
      );

      const total = await instance.itemTotal();
      const saved = await repasted(instance, short, resolvedTo(address), existing);

      assert.ok(saved !== null && saved.item.id === stale.id && !saved.created);
      assert.equal(await instance.itemTotal(), total);

      const item = await instance.detail(stale.id);

      assert.deepEqual(
        [item.normalizedUrl, item.source, item.kind, item.readingProgress],
        [parseLink(address).normalizedUrl, "reddit", kind, 40],
      );
      assert.deepEqual(aliasesAt(instance, short), [aliasRow(short, address, stale.id)]);
      assert.deepEqual(
        fetchJobsOf(instance, stale.id)
          .filter((job) => job.address === stale.share)
          .map((job) => job.state),
        ["done"],
      );
      assert.equal(fetchesAt(instance, stale.id, address), fetches);
    });
  });
});
