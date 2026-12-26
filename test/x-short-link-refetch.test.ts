import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { claimedNew } from "./bot-task-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { fetchJobsOf, firstResolved } from "./short-link-fixtures.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { withdrawnQuote } from "./x-passage-race.ts";
import { xClient } from "./x-thread-client.ts";
import { thread, withQuote } from "./x-thread-fixtures.ts";

describe("the Daily check fetches an Item saved through a short link again at the address of its X post", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  const savedThrough = async (short: string, id: string, quoted: string) => {
    const url = `https://x.com/someone/status/${id}`;
    const made = await firstResolved(instance, short, url);

    assert.ok(made !== null);
    await instance.settledItem(made.item.id);

    const item = await xClient(instance).saved({
      url,
      content: JSON.stringify(withQuote(thread([], { id, text: "Saved words." }), quoted)),
    });

    await instance.settledItem(item.id);
    assert.equal(item.id, made.item.id);
    assert.equal((await instance.detail(item.id)).originalUrl, short);

    return { itemId: item.id, opened: fetchJobsOf(instance, item.id).length };
  };

  const openedSince = ({ itemId, opened }: Readonly<{ itemId: number; opened: number }>) =>
    fetchJobsOf(instance, itemId)
      .slice(opened)
      .map(({ address }) => address);

  it("after X reports the post edited", async () => {
    const id = "1000000000000000201";
    const saved = await savedThrough("https://t.co/edited", id, "1000000000000000071");

    assert.deepEqual(await appliedUnderLease(instance, [{ id, action: "rehydrate" }], Date.now()), {
      kind: "applied",
      removed: 0,
      refreshed: 1,
    });
    assert.deepEqual(openedSince(saved), [`https://x.com/i/status/${id}`]);
  });

  it("after a removed quote with no place in the post text clears the Item", async () => {
    const id = "1000000000000000202";
    const quoted = "1000000000000000072";
    const saved = await savedThrough("https://t.co/cleared", id, quoted);

    instance.database.exec(
      "update x_posts set start = null, length = null where item_id = ? and role = 'quoted'",
      saved.itemId,
    );
    assert.deepEqual(await withdrawnQuote(instance, quoted), {
      kind: "applied",
      removed: 1,
      refreshed: 1,
    });
    assert.equal(
      instance.database.rowCount("items", "id = ? and post_text is null", saved.itemId),
      1,
    );
    assert.deepEqual(openedSince(saved), [`https://x.com/i/status/${id}`]);
    await instance.settledItem(saved.itemId);
    assert.equal(
      instance.database.rowCount(
        "items",
        "id = ? and fetch_result = 'not-requested'",
        saved.itemId,
      ),
      1,
    );
  });

  it("after a removed quote is cut while a fetch is open", async () => {
    const id = "1000000000000000203";
    const quoted = "1000000000000000073";
    const saved = await savedThrough("https://t.co/restarted", id, quoted);
    const address = `https://x.com/someone/status/${id}`;

    await claimedNew(instance, { kind: "fetch", itemId: saved.itemId, address });
    assert.deepEqual(await withdrawnQuote(instance, quoted), {
      kind: "applied",
      removed: 1,
      refreshed: 0,
    });
    assert.deepEqual(openedSince(saved), [address, `https://x.com/i/status/${id}`]);
  });
});
