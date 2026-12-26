import assert from "node:assert/strict";

import { parseHTML } from "linkedom";
import { describe, it } from "vitest";

import type { CommentNode } from "../src/core/contract/comment-view.ts";
import { DatabaseContext } from "../web/src/data/database-context.ts";
import { projectDom } from "../web/src/reader/dom-projection.ts";
import { HighlightsContext } from "../web/src/reader/highlights-context.ts";
import { useCommentPages } from "../web/src/reader/use-comment-pages.ts";
import { keptGlobals } from "./kept-globals.ts";
import { DATABASE, openOn, reactPage } from "./react-page.ts";

const { createElement } = await import("react");

const HIGHLIGHTS = {
  items: [],
  spans: new Map(),
  failure: null,
  reveal: null,
  keep: () => {},
  remove: () => Promise.resolve(true),
  dismiss: () => {},
  show: () => {},
};

const node = (id: string, parentId: string | null, depth: number): CommentNode => ({
  kind: "comment",
  id,
  parentId,
  depth,
  author: "ada",
  body: "Words.",
  postedAt: null,
  byAuthor: false,
  points: null,
});
function isRange(value: object): value is Range {
  return "intersectsNode" in value;
}

describe("the text of the Reader", () => {
  const page = reactPage();

  it("counts every reply under a folded comment, also those below its replies", async () => {
    const nodes = [node("a", null, 0), node("b", "a", 1), node("c", "b", 2), node("d", "a", 1)];
    let counts: ReadonlyMap<string, number> = new Map();

    function Probe() {
      ({ counts } = useCommentPages(nodes, 1));

      return null;
    }

    const { close } = await openOn(
      page,
      createElement(
        DatabaseContext,
        { value: DATABASE },
        createElement(HighlightsContext, { value: HIGHLIGHTS }, createElement(Probe)),
      ),
    );

    assert.deepEqual([counts.get("a"), counts.get("b"), counts.get("d")], [3, 1, undefined]);
    await close();
  });

  it("places a selection in whole characters, also after an emoji", (t) => {
    const { window, document } = parseHTML("<!doctype html><p>🦊🦊 red fox</p>");

    t.onTestFinished(keptGlobals(["Text", "HTMLElement"]));
    Object.defineProperty(globalThis, "Text", { configurable: true, value: window.Text });
    Object.defineProperty(globalThis, "HTMLElement", {
      configurable: true,
      value: window.HTMLElement,
    });

    const root = document.querySelector("p");
    const words = root?.firstChild;

    assert.ok(root && words);

    const from = "🦊🦊 ".length;
    const range = {
      intersectsNode: () => true,
      startContainer: words,
      startOffset: from,
      endContainer: words,
      endOffset: from + "red".length,
    };

    assert.ok(isRange(range));

    assert.deepEqual(projectDom(root).spanOf(range), { start: 3, end: 6 });
  });
});
