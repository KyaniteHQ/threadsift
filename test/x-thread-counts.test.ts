import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { Instance, SECRET_KEY } from "./instance.ts";
import { xClient } from "./x-thread-client.ts";
import { reply, thread } from "./x-thread-fixtures.ts";

const FOLLOW_UPS = 3;

const OTHERS = 7;

function followedPost(id: string, reported: number) {
  const root = BigInt(id);
  const followUps = Array.from({ length: FOLLOW_UPS }, (_, index) =>
    reply(root + 1n + BigInt(index), index === 0 ? id : root + BigInt(index), {
      author: "someone",
    }),
  );
  const others = Array.from({ length: OTHERS }, (_, index) =>
    reply(root + 10n + BigInt(index), id, { author: `reader${String(index)}` }),
  );
  const value = thread([...followUps, ...others], { id });

  return { ...value, post: { ...value.post, replies: reported } };
}

describe("the reply count X reports is stored as X gave it, beside the follow-ups that moved into the post text", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  after(() => instance.close());

  const read = async (id: string, reported: number) => {
    const item = await xClient(instance).saved({
      url: `https://x.com/someone/status/${id}`,
      content: JSON.stringify(followedPost(id, reported)),
    });

    await instance.settledItem(item.id);

    return instance.detail(item.id);
  };

  it("shows X's count as the total and no stub when the follow-ups and the replies hold all of it", async () => {
    const detail = await read("1000000000000000101", 10);

    assert.equal(detail.comments.reported, 10);
    const { view } = detail.comments;

    assert.ok("count" in view);
    assert.deepEqual(view.count, { filter: "unfiltered", shown: OTHERS, total: 10 });
    assert.deepEqual(
      detail.comments.nodes.map(({ kind }) => kind),
      Array.from({ length: OTHERS }, () => "comment"),
    );
  });

  it("shows X's count as the total and ends the replies with a stub when X reports more than the follow-ups and replies hold", async () => {
    const detail = await read("1000000000000000201", 40);

    assert.equal(detail.comments.reported, 40);
    const { view } = detail.comments;

    assert.ok("count" in view);
    assert.deepEqual(view.count, { filter: "unfiltered", shown: OTHERS, total: 40 });
    assert.deepEqual(
      detail.comments.nodes.map(({ kind }) => kind),
      [...Array.from({ length: OTHERS }, () => "comment"), "more"],
    );
  });
});
