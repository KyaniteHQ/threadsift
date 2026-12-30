import {
  ItemReadResponseSchema,
  SavedItemResponseSchema,
} from "../src/core/contract/item-route-wire.ts";
import type { Instance, Json } from "./instance.ts";
import { xAddressOf } from "./x-intake-fixtures.ts";
import { reply, thread } from "./x-thread-fixtures.ts";

export const FACT =
  "Run sqlite3 app.db '.backup copy.db' while writers are busy, then check the copy.";

export const replyOf = (post: string, place: number) => String(BigInt(post) + BigInt(place));

function said(post: string, place: number, text: string, parent = post) {
  return reply(BigInt(replyOf(post, place)), parent, { author: `user_${String(place)}`, text });
}

export function threadOf(post: string, text = `The text of ${post}.`): string {
  const replies = [
    said(post, 1, `${FACT} First.`),
    said(post, 2, ""),
    said(post, 3, `${FACT} Third.`, replyOf(post, 2)),
    said(post, 4, "Thanks!"),
    said(post, 5, "lol"),
    said(post, 6, `${FACT} Sixth.`),
  ];

  return JSON.stringify(thread(replies, { id: post, text }));
}

function shortThreadOf(post: string, text = "Text."): string {
  return JSON.stringify(
    thread([said(post, 1, "The page behind the link settles it for good.")], { id: post, text }),
  );
}

async function pasted(
  instance: Instance,
  post: string,
  extra: Readonly<Record<string, Json>>,
): Promise<number> {
  const { item } = await instance.read("POST", "/api/v1/items", SavedItemResponseSchema, {
    url: xAddressOf(post),
    ...extra,
  });

  return item.id;
}

export const pastedThread = (
  instance: Instance,
  post: string,
  { text, ...extra }: Readonly<{ text?: string; digest?: Json }> = {},
) => pasted(instance, post, { content: shortThreadOf(post, text), ...extra });

export function readerOf(current: () => Instance) {
  const paste = (post: string, extra: Readonly<Record<string, Json>>) =>
    pasted(current(), post, extra);

  const listed = async (id: number) =>
    (await current().read("GET", "/api/v1/items", ItemReadResponseSchema)).items.find(
      (item) => item.id === id,
    );

  const nodes = async (id: number, post: string) =>
    (await current().detail(id)).comments.nodes.map(
      ({ kind, id: node }) => `${kind}:${String(BigInt(node) - BigInt(post))}`,
    );

  const view = async (id: number) => (await current().detail(id)).comments.view;

  return { paste, listed, nodes, view };
}
