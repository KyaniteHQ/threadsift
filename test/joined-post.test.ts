import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { markdownTree } from "../src/core/kernel/markdown-images.ts";
import type { MarkdownNode } from "../src/core/kernel/markdown-images.ts";
import { joinedPost } from "../src/features/x/core/x-joined-post.ts";
import { drawing, hostileText } from "./hostile-text.ts";

const TEXTS = 300;

const PLAIN = {
  post: "the first words",
  quoted: "the quoted words",
  followUp: "more words",
  last: "the last words",
};

const PARTS = ["post", "quoted", "followUp", "last"] as const;

type Texts = Readonly<Record<(typeof PARTS)[number], string>>;

const post = (id: string, text: string) => ({
  id,
  author: "asker",
  text,
  postedAt: null,
  likes: null,
  images: [],
});

function joined(texts: Texts) {
  const { thread, posts } = joinedPost(
    {
      post: {
        ...post("1", texts.post),
        replies: null,
        quoted: [{ id: "9", author: "other", text: texts.quoted, postedAt: null, images: [] }],
      },
      replies: [
        { ...post("2", texts.followUp), parentId: "1" },
        { ...post("3", texts.last), parentId: "2" },
      ],
    },
    new Set(["2", "3"]),
    {},
  );
  const { text } = thread.post;

  return { text, slices: posts.map(({ start, end }) => text.slice(start ?? 0, end ?? 0)) };
}

function placeOf(blocks: ReadonlyArray<MarkdownNode>, text: string, words: string): string | null {
  for (const { type, position, children = [] } of blocks) {
    if (text.slice(position?.start.offset, position?.end.offset) === words) return type;

    const inside = placeOf(children, text, words);

    if (inside !== null) return `${type} > ${inside}`;
  }

  return null;
}

const PLACES: Texts = {
  post: "paragraph",
  quoted: "blockquote > paragraph",
  followUp: "paragraph",
  last: "paragraph",
};

describe.each(PARTS)("open Markdown in the %s text", (part) => {
  it("ends with that text, so every other part keeps its own place", () => {
    const draw = drawing(5);

    for (let round = 0; round < TEXTS; round += 1) {
      const { text, slices } = joined({ ...PLAIN, [part]: hostileText(draw) });
      const [root] = markdownTree(text).nodes;
      const others = PARTS.filter((other) => other !== part);

      assert.deepEqual(
        others.map((other) => [other, placeOf(root?.children ?? [], text, PLAIN[other])]),
        others.map((other) => [other, PLACES[other]]),
        JSON.stringify(text),
      );
      assert.deepEqual(
        others.filter((other) => slices[PARTS.indexOf(other)]?.endsWith(PLAIN[other]) !== true),
        [],
        `the range of each post holds its own words: ${JSON.stringify([text, slices])}`,
      );
    }
  });
});
