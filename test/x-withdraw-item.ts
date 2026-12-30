import assert from "node:assert/strict";

import { projectText } from "../src/core/contract/text-projection.ts";
import { selectorIn } from "./highlight-selector.ts";
import type { Instance } from "./instance.ts";
import { highlightPath, notePassage } from "./passage-fixtures.ts";
import { supplyDigest } from "./supplied-digest-fixtures.ts";
import { digestOf } from "./x-intake-bodies.ts";
import { xAddressOf } from "./x-intake-fixtures.ts";
import { DIGEST, xClient } from "./x-thread-client.ts";
import { reply, thread, withQuote } from "./x-thread-fixtures.ts";

const OWN = "The own words of the post.";
const QUOTED = "The quoted words of carol.";
const FOLLOW_UP = "The later words of the author.";
const KEPT = "The kept words of bob.";
const PLAIN = "The plain words of dave.";

export async function marked(
  instance: Instance,
  itemId: number,
  text: string,
  words: string,
  commentId?: string,
) {
  const { revisions } = (await instance.detail(itemId)).highlights;
  const answer = await instance.send("POST", `/api/items/${String(itemId)}/highlights`, {
    target: commentId === undefined ? { kind: "post" } : { kind: "comment", commentId },
    revision: commentId === undefined ? revisions.post : revisions.comments,
    selector: selectorIn(projectText(text), words),
  });

  assert.equal(answer.status, 201, answer.body);
}

export async function fullXItem(instance: Instance, post: bigint) {
  const id = String(post);
  const [quoted, followUp, kept, plain] = [post - 1n, post + 2n, post + 3n, post + 4n].map(String);

  assert.ok(quoted !== undefined && followUp !== undefined);
  assert.ok(kept !== undefined && plain !== undefined);

  const value = thread(
    [
      reply(post + 2n, id, { author: "someone", text: FOLLOW_UP }),
      reply(post + 3n, id, { text: KEPT }),
      reply(post + 4n, id, { author: "dave", text: PLAIN }),
    ],
    { id, text: OWN },
  );
  const paste = {
    url: xAddressOf(id),
    content: JSON.stringify(withQuote(value, quoted, QUOTED)),
  };
  const { saved } = xClient(instance);
  const { id: itemId } = await saved(paste);
  const text = (await instance.detail(itemId)).postText ?? "";

  await marked(instance, itemId, text, "own words");
  await marked(instance, itemId, text, "quoted words");
  await marked(instance, itemId, text, "later words");
  await marked(instance, itemId, KEPT, "kept words", kept);
  await marked(instance, itemId, PLAIN, "plain words", plain);
  await saved({ ...paste, digest: { ...DIGEST, keptComments: [kept] } });
  await instance.settledItem(itemId);
  await supplyDigest(instance, itemId, digestOf());

  const path = `/api/items/${String(itemId)}/note`;

  assert.equal((await instance.send("PUT", path, { body: "Mine.", revision: 0 })).status, 200);

  for (const highlight of (await instance.detail(itemId)).highlights.items) {
    await notePassage(instance, highlightPath(itemId, highlight.id), "A remark.");
  }

  return { itemId, id, quoted, followUp, kept, plain };
}

export type FullXItem = Awaited<ReturnType<typeof fullXItem>>;

export const sameIds = (item: FullXItem, beside: FullXItem) =>
  (["id", "quoted", "followUp", "kept", "plain"] as const)
    .map(
      (part) => `
  update x_posts set id = '${item[part]}' where item_id = ${String(beside.itemId)} and id = '${beside[part]}';
  update thread_comments set id = '${item[part]}' where item_id = ${String(beside.itemId)} and id = '${beside[part]}';
  update highlights set comment_id = '${item[part]}' where item_id = ${String(beside.itemId)} and comment_id = '${beside[part]}';`,
    )
    .join("\n");
