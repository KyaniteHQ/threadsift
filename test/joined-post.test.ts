import assert from "node:assert/strict";

import { describe, it } from "vitest";

import { markdownTree } from "../src/core/kernel/markdown-images.ts";
import { joinedPost } from "../src/features/x/core/x-joined-post.ts";
import { drawing, hostileText } from "./hostile-text.ts";

const TEXTS = 300;

const LAST = "the last words";

const post = (id: string, text: string) => ({
  id,
  author: "asker",
  text,
  postedAt: null,
  likes: null,
  images: [],
});

function joined(texts: Readonly<Record<"post" | "quoted" | "followUp", string>>): string {
  const { thread } = joinedPost(
    {
      post: {
        ...post("1", texts.post),
        replies: null,
        quoted: [{ id: "9", author: "other", text: texts.quoted, postedAt: null, images: [] }],
      },
      replies: [
        { ...post("2", texts.followUp), parentId: "1" },
        { ...post("3", LAST), parentId: "2" },
      ],
    },
    new Set(["2", "3"]),
    {},
  );

  return thread.post.text;
}

const PLAIN = { post: "the first words", quoted: "the quoted words", followUp: "more words" };

describe.each(["post", "quoted", "followUp"] as const)("open Markdown in the %s text", (part) => {
  it("ends with that text, so the part after it stays a paragraph of its own", () => {
    const draw = drawing(5);

    for (let round = 0; round < TEXTS; round += 1) {
      const hostile = hostileText(draw);
      const text = joined({ ...PLAIN, [part]: hostile });
      const { nodes } = markdownTree(text);

      assert.ok(
        nodes.some(
          ({ type, position }) =>
            type === "paragraph" &&
            position?.start.offset !== undefined &&
            text[position.start.offset - 1] === "\n" &&
            text.slice(position.start.offset, position.end.offset) === LAST,
        ),
        JSON.stringify(text),
      );
    }
  });
});
