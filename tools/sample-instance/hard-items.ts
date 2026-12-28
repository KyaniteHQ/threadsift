import { codePointCount } from "../../src/core/contract/code-points.ts";
import { selectorAt } from "../../src/core/contract/highlight-anchor.ts";
import { ItemDetailResponseSchema } from "../../src/core/contract/item-route-wire.ts";
import { projectText } from "../../src/core/contract/text-projection.ts";
import type { Instance } from "./instance.ts";
import { ARTICLE_ITEMS } from "./library-articles.ts";
import type { Comment, Ids, SeedItem } from "./seed-types.ts";
import { reddit } from "./seed-wire.ts";
import { pasteAll } from "./seed.ts";
import { sequence } from "./sequence.ts";

const DEEPEST_REPLY = 9;

const long = (word: string, length: number) =>
  word.repeat(Math.ceil(length / word.length)).slice(0, length);

export const LONG_WORD = long("Donaudampfschifffahrtsgesellschaft", 120);
export const LONG_NAME = long("Rechtsschutzversicherungsgesellschaften", 80);
const FENCE = "`".repeat(3);

const lines = (count: number, line: (index: number) => string, between: string) =>
  Array.from({ length: count }, (_, index) => line(index)).join(between);

const ARTICLE = [
  `A paragraph with ${LONG_WORD} in it, a [link](https://homelab-notes.example/${long("very-long-path-", 160)}) and \`${long("inline_code_", 90)}\`.[^1]`,
  `## ${LONG_NAME}`,
  `${FENCE}sh\n${lines(24, (index) => `restic --repo /mnt/shelf/${long("folder-", 120)} backup ${String(index)}`, "\n")}\n${FENCE}`,
  `| Column one | ${long("Column", 60)} | Three | Four |\n| --- | --- | --- | --- |\n| 1 | ${long("value", 80)} | 3 | 4 |`,
  "Short marks stand side by side: oak elm ash.",
  `> ${LONG_WORD}`,
  `1. One\n   - Nested ${LONG_WORD}\n2. Two`,
  lines(
    12,
    () =>
      "Plain words fill the page so that it scrolls well past one window and the footnotes stand far below the first screen of the Reader.",
    "\n\n",
  ),
  `[^1]: A note with ${LONG_WORD}`,
].join("\n\n");

const MARKED = ["oak", "elm", "ash."];

const replyAt = (depth: number): Comment => ({
  id: `hz${String(depth)}`,
  author: `nested_reply_writer_${String(depth)}`,
  body: depth % 3 === 0 ? LONG_WORD : `Reply number ${String(depth)}`,
  score: depth,
  replies: depth < DEEPEST_REPLY ? [replyAt(depth + 1)] : [],
});

const SUBREDDIT = "abcdefghijklmnopqrstu";

const DIGEST = {
  title: LONG_WORD,
  topic: LONG_NAME,
  tags: [long("Tagwordwithoutspaces", 80), long("Zweitesschlagwort", 80), "short"],
  summary: `${LONG_WORD} opens the first line.\nThe second line is short.`,
  keyPoints: [LONG_WORD, "A plain point."],
};

export const HARD_NAMES: ReadonlyArray<string> = [DIGEST.topic, ...DIGEST.tags];

const HARD_ITEMS: ReadonlyArray<SeedItem> = [
  {
    key: "hard-page",
    url: `https://homelab-notes.example/${long("hard-page-", 90)}`,
    page: { title: LONG_WORD, author: LONG_NAME, markdown: ARTICLE },
    digest: DIGEST,
  },
  {
    key: "hard-thread",
    url: `https://www.reddit.com/r/${SUBREDDIT}/comments/hard1/x/`,
    content: reddit({
      id: "hard1",
      subreddit: SUBREDDIT,
      title: LONG_WORD,
      author: "a_reddit_name_of_20c",
      text: ARTICLE,
      comments: [replyAt(0)],
      total: DEEPEST_REPLY + 1,
    }),
    digest: { ...DIGEST, keptComments: ["hz0", "hz3", "hz9"] },
  },
];

export const seedPlainItem = (instance: Readonly<Instance>): Promise<Ids> =>
  pasteAll(
    instance,
    ARTICLE_ITEMS.filter(({ key }) => key === "ups"),
  );

export async function seedHardItems(instance: Readonly<Instance>): Promise<Ids> {
  const ids = await pasteAll(instance, HARD_ITEMS);

  await sequence(Object.values(ids), async (id) => {
    const path = `/api/items/${String(id)}`;

    await instance.send("PUT", `${path}/note`, { body: `A kept note. ${LONG_WORD}`, revision: 0 });

    const { item } = ItemDetailResponseSchema.parse(await instance.send("GET", path));

    await instance.send("PUT", `${path}/read`, { read: true, itemRevision: item.revision });

    const text = projectText(item.postText ?? "");

    await sequence(MARKED, async (exact) => {
      const start = codePointCount(text, text.indexOf(exact));

      await instance.send("POST", `${path}/highlights`, {
        target: { kind: "post" },
        revision: item.highlights.revisions.post,
        selector: { ...selectorAt(text, start, exact.length) },
      });
    });
  });

  return ids;
}
