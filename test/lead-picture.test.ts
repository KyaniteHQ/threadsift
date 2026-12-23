import assert from "node:assert/strict";
import { describe, it } from "node:test";

import remarkParse from "remark-parse";
import remarkRehype from "remark-rehype";
import { unified } from "unified";

import { GFM_PLUGINS } from "../src/core/contract/gfm-markdown.ts";
import { projectTree } from "../src/core/contract/text-projection.ts";
import type { HastNode } from "../src/core/contract/text-projection.ts";
import { LEAD_PICTURE, rehypeLeadPicture } from "../web/src/lead-picture.ts";

const HEAD = "/api/files/items/7/img-7-0-0.png";
const LATER = "/api/files/items/7/img-7-0-1.png";
const PICTURE = `![The rack](${HEAD})`;
const OPENING =
  "I moved every service from a rack server to one small machine in the hall cupboard. It has run for four months.";
const PROCESSOR = unified().use(remarkParse).use(GFM_PLUGINS).use(remarkRehype);

const treeOf = (...blocks: ReadonlyArray<string>): HastNode =>
  PROCESSOR.runSync(PROCESSOR.parse(blocks.join("\n\n")));

const leavesOut = (tree: HastNode): boolean =>
  (rehypeLeadPicture(HEAD)(tree).children ?? []).some(
    (block: Readonly<HastNode>) => block.properties?.className === LEAD_PICTURE,
  );

const isLeftOut = (...blocks: ReadonlyArray<string>): boolean => leavesOut(treeOf(...blocks));

describe("an article's text leaves its first picture to the Reader's head", () => {
  it("leaves out the head's picture when it opens the text", () => {
    assert.equal(isLeftOut(PICTURE, OPENING, "The end."), true);
    assert.equal(isLeftOut(PICTURE, "## What runs on it", OPENING), true);
  });

  it("keeps a picture that stands later, is another one, or is the whole text", () => {
    assert.equal(isLeftOut(OPENING, PICTURE, OPENING), false);
    assert.equal(isLeftOut(`![The rack](${LATER})`, OPENING), false);
    assert.equal(isLeftOut(PICTURE), false);
  });

  it("keeps a picture with a caption", () => {
    assert.equal(isLeftOut(`![The rack](${HEAD} "The rack in May")`, OPENING), false);
    assert.equal(isLeftOut(`${PICTURE} The rack in May`, OPENING), false);
    assert.equal(isLeftOut(PICTURE, "The rack in May.", OPENING), false);
    assert.equal(isLeftOut(PICTURE, `*${OPENING}*`, OPENING), false);
    assert.equal(isLeftOut(PICTURE, `${OPENING} Photo: Ada Example`, OPENING), false);
    assert.equal(isLeftOut(PICTURE, `${OPENING} (Ada Example)`, OPENING), false);
  });

  it("keeps a picture that is a link or carries a Highlight", () => {
    const highlighted: HastNode = {
      type: "root",
      children: [
        {
          type: "element",
          tagName: "p",
          children: [
            { type: "element", tagName: "img", properties: { src: HEAD, dataHighlights: "4" } },
          ],
        },
        { type: "element", tagName: "p", children: [{ type: "text", value: OPENING }] },
      ],
    };

    assert.equal(isLeftOut(`[${PICTURE}](https://example.com/rack)`, OPENING), false);
    assert.equal(leavesOut(highlighted), false);
  });

  it("keeps the text that Highlights are found in", () => {
    const tree = treeOf(PICTURE, OPENING);

    assert.equal(projectTree(rehypeLeadPicture(HEAD)(tree)).text, projectTree(tree).text);
  });
});
