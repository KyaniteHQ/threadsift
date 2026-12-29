import type { Instance } from "./instance.ts";
import type { Ids, SeedItem } from "./seed-types.ts";
import { xThread } from "./seed-wire.ts";
import { highlightPost, itemDetail, pasteAll } from "./seed.ts";
import { sequence } from "./sequence.ts";

const DEEPEST_REPLY = 9;

const long = (word: string, length: number) =>
  word.repeat(Math.ceil(length / word.length)).slice(0, length);

const LONG_WORD = long("Donaudampfschifffahrtsgesellschaft", 120);
const LONG_NAME = long("Rechtsschutzversicherungsgesellschaften", 80);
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

const POST_ID = "3000000000000000900";

const replyId = (depth: number) => `300000000000000091${String(depth)}`;

const REPLIES = Array.from({ length: DEEPEST_REPLY + 1 }, (_, depth) => ({
  id: replyId(depth),
  parentId: depth === 0 ? POST_ID : replyId(depth - 1),
  author: `nested_reply_writer_${String(depth)}`,
  text: depth % 3 === 0 ? LONG_WORD : `Reply number ${String(depth)}`,
  likes: depth,
}));

const DIGEST = {
  title: LONG_WORD,
  topic: LONG_NAME,
  tags: [long("Tagwordwithoutspaces", 80), long("Zweitesschlagwort", 80), "short"],
  summary: `${LONG_WORD} opens the first line.\nThe second line is short.`,
  keyPoints: [LONG_WORD, "A plain point."],
};

const HARD_ITEMS: ReadonlyArray<SeedItem> = [
  {
    key: "hard-page",
    url: `https://homelab-notes.example/${long("hard-page-", 90)}`,
    page: { title: LONG_WORD, author: LONG_NAME, markdown: ARTICLE },
    digest: DIGEST,
  },
  {
    key: "hard-thread",
    url: `https://x.com/an_x_handle_of_20chr/status/${POST_ID}`,
    content: xThread({
      id: POST_ID,
      author: "an_x_handle_of_20chr",
      text: ARTICLE,
      replies: REPLIES,
    }),
    digest: { ...DIGEST, keptComments: [replyId(0), replyId(3), replyId(9)] },
  },
];

export async function seedHardItems(instance: Readonly<Instance>): Promise<Ids> {
  const ids = await pasteAll(instance, HARD_ITEMS);

  await sequence(Object.values(ids), async (id) => {
    const path = `/api/items/${String(id)}`;

    await instance.send("PUT", `${path}/note`, { body: `A kept note. ${LONG_WORD}`, revision: 0 });

    const item = await itemDetail(instance, id);

    await instance.send("PUT", `${path}/read`, { read: true, itemRevision: item.revision });
    await highlightPost(instance, item, MARKED);
  });

  return ids;
}
