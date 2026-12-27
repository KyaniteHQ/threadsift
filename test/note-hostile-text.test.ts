import assert from "node:assert/strict";

import { beforeAll, describe, it } from "vitest";

import { markdownTree } from "../src/core/kernel/markdown-images.ts";
import type { MarkdownNode } from "../src/core/kernel/markdown-images.ts";
import { itemNote } from "../src/features/item-note/core/item-note.ts";
import type { ItemNoteInput } from "../src/features/item-note/core/item-note.ts";
import { itemWikiSections, topicWikiHeader } from "../src/features/vault/core/vault-markdown.ts";

const PIECES = [
  "word",
  " ",
  "\n",
  "\n\n",
  "\t",
  "    ",
  "- ",
  "1. ",
  "> ",
  "`",
  "```\n",
  "*",
  "|",
  "\\",
  "!",
  "[",
  "]",
  "<!--",
  "<b>",
  "<div>\n",
  "<script>",
  "%%",
  "[[Index]]",
  "![[Index]]",
  "![x](https://e.test/p.png)",
  "[x](obsidian://new?file=a)",
  "[x]: obsidian://new\n",
  "[x][x]",
  "<obsidian://new>",
];

const MARKDOWN_TEXTS = 300;

const PLAIN_TEXTS = 100;

function drawing(seed: number): (below: number) => number {
  let state = seed;

  return (below) => {
    state = (Math.imul(state, 1_103_515_245) + 12_345) % 2_147_483_648;

    return Math.floor((Math.abs(state) / 2_147_483_648) * below);
  };
}

function hostileText(draw: (below: number) => number): string {
  return Array.from({ length: 2 + draw(9) }, () => PIECES[draw(PIECES.length)]).join("");
}

const NOTE: ItemNoteInput = {
  id: 9,
  source: "reddit",
  kind: "reddit-post",
  url: "https://example.com/",
  author: "asker",
  community: "science",
  postedAt: null,
  savedAt: 1_700_000_100_000,
  fetchedAt: null,
  topic: null,
  tags: [],
  title: "A title",
  summary: null,
  keyPoints: [],
  highlights: [],
  note: null,
  postText: null,
  storedImages: [],
  comments: [],
};

const noteOf = (fields: Readonly<Partial<ItemNoteInput>>) =>
  itemNote({ ...NOTE, ...fields }, { links: [], omittedImages: [] });

const commentsWith = (body: string): ItemNoteInput["comments"] =>
  [0, 1].map((depth) => ({
    kind: "comment",
    id: String(depth),
    parentId: null,
    depth,
    author: "someone",
    byAuthor: false,
    body,
    postedAt: null,
    points: null,
  }));

const TITLE = "Another title";

const MARKDOWN_FIELDS: Readonly<Record<string, (text: string) => string>> = {
  "the post text": (text) => noteOf({ postText: text }),
  "a comment": (text) => noteOf({ comments: commentsWith(text) }),
};

const PLAIN_FIELDS: Readonly<Record<string, (text: string) => string>> = {
  "the title": (text) => noteOf({ title: text }),
  "the Summary": (text) => noteOf({ summary: text }),
  "a Key point": (text) => noteOf({ keyPoints: [text] }),
  "a Highlight": (text) => noteOf({ highlights: [{ exact: text, found: true }] }),
  "the Note": (text) => noteOf({ note: text }),
  "a link to a Topic": (text) =>
    itemWikiSections({ topicId: 1, digestTopic: text, related: [] }).join("\n"),
  "a link to an Item": (text) =>
    itemWikiSections({
      topicId: null,
      digestTopic: null,
      related: [{ id: 1, title: text, reason: TITLE }],
    }).join("\n"),
  "the reason of a Related Item": (text) =>
    itemWikiSections({
      topicId: null,
      digestTopic: null,
      related: [{ id: 1, title: TITLE, reason: text }],
    }).join("\n"),
  "the name of a Topic": (text) => topicWikiHeader({ name: text, overview: null }, []),
  "the Overview of a Topic": (text) => topicWikiHeader({ name: TITLE, overview: text }, []),
};

function withoutFrontMatter(note: string): string {
  return note.replace(/^---\n[^]*?\n---\n/u, "");
}

const CODE = new Set(["code", "inlineCode"]);

function rawTexts(note: string): string {
  let text = note;

  for (const { type, position } of markdownTree(note).nodes) {
    const from = position?.start.offset;
    const to = position?.end.offset;

    if (CODE.has(type) && from !== undefined && to !== undefined) {
      text = text.slice(0, from) + " ".repeat(to - from) + text.slice(to);
    }
  }

  return text;
}

const OWN_LINK = /(?<!!)\[\[Threadsift\/[^\]|]*(?:\|(?<label>[^\n]*?))?\]\]/gu;

const ACTING_ADDRESS = /^(?!https?:|mailto:)[a-z][\d+.a-z-]*:/iu;

const DANGERS = {
  "raw HTML": ["html"],
  "a picture from the web": ["image", "imageReference"],
  "a link that starts another program": ["link", "definition"],
} as const;

const OBSIDIAN = "Obsidian syntax";

function acts({ type, url }: MarkdownNode, types: ReadonlyArray<string>): boolean {
  return (
    types.includes(type) && (url === undefined || type === "image" || ACTING_ADDRESS.test(url))
  );
}

function dangersIn(note: string): ReadonlyArray<string> {
  const { nodes } = markdownTree(note);
  const linksAsLabels = note.replaceAll(OWN_LINK, (_link, label?: string) => label ?? "");

  return [
    ...Object.entries(DANGERS)
      .filter(([, types]) => nodes.some((node) => acts(node, types)))
      .map(([danger]) => danger),
    ...(/\[\[|%%/u.test(rawTexts(linksAsLabels)) ? [OBSIDIAN] : []),
  ];
}

function firstTexts(write: (text: string) => string, texts: number): ReadonlyMap<string, string> {
  const draw = drawing(7);
  const found = new Map<string, string>();

  for (let round = 0; round < texts; round += 1) {
    const text = hostileText(draw);

    for (const danger of dangersIn(withoutFrontMatter(write(text)))) {
      if (!found.has(danger)) found.set(danger, text);
    }
  }

  return found;
}

const BLOCKS = ["blockquote", "code", "listItem", "table"];

function blocksOf(markdown: string): ReadonlyArray<number> {
  const { nodes } = markdownTree(markdown);

  return BLOCKS.map((block) => nodes.filter(({ type }) => type === block).length);
}

function postTextIn(note: string): string {
  return note.split("## Original post\n\n").at(1) ?? "";
}

it("a post keeps its lists, quotes and code when its raw HTML becomes text", () => {
  const draw = drawing(11);

  for (let round = 0; round < PLAIN_TEXTS; round += 1) {
    const text = hostileText(draw);
    const note = noteOf({ postText: text });

    assert.deepEqual(blocksOf(postTextIn(note)), blocksOf(text), JSON.stringify([text, note]));
  }
});

describe.each(Object.entries({ ...MARKDOWN_FIELDS, ...PLAIN_FIELDS }))(
  "text of a stranger in %s of a note never becomes",
  (field, write) => {
    let found: ReadonlyMap<string, string> = new Map();

    beforeAll(() => {
      found = firstTexts(write, field in MARKDOWN_FIELDS ? MARKDOWN_TEXTS : PLAIN_TEXTS);
    });

    it.each([...Object.keys(DANGERS), OBSIDIAN])("%s", (danger) => {
      assert.equal(found.get(danger), undefined);
    });
  },
);
