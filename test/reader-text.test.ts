import assert from "node:assert/strict";

import { parseHTML } from "linkedom";
import { afterAll, beforeAll, describe, it, onTestFinished } from "vitest";

import type { CommentNode } from "../src/core/contract/comment-view.ts";
import { postMarkdown } from "../src/core/contract/pasted-text-contract.ts";
import { projectText } from "../src/core/contract/text-projection.ts";
import { DatabaseContext } from "../web/src/data/database-context.ts";
import { projectDom } from "../web/src/reader/dom-projection.ts";
import { HighlightsContext } from "../web/src/reader/highlights-context.ts";
import { PostText } from "../web/src/reader/PostText.tsx";
import { useCommentPages } from "../web/src/reader/use-comment-pages.ts";
import { keptGlobals } from "./kept-globals.ts";
import { DATABASE, drawn, openOn, reactPage } from "./react-page.ts";

const { createElement } = await import("react");

const HIGHLIGHTS = {
  quoteLanguage: () => "",
  items: [],
  spans: new Map(),
  failure: null,
  reveal: null,
  keep: () => Promise.resolve(),
  remove: () => Promise.resolve("removed" as const),
  open: () => {},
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
      ({ counts } = useCommentPages(nodes));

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
    onTestFinished(close);

    assert.deepEqual([counts.get("a"), counts.get("b"), counts.get("d")], [3, 1, undefined]);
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

const ITEM_ID = 7;
const STORED = `/api/files/items/${String(ITEM_ID)}/img-1-0-0.png`;
const IMAGES = [{ url: STORED, width: 40, height: 30, sourceUrl: "https://example.com/fox.png" }];
const PASTED = postMarkdown(
  "reddit",
  "# x\n[1]: https://example.org/source\n\n  ~~x~~ List<String>  two`````spaces\n",
);
const POSTS = [
  "One[^1] and two[^footnote-label].\n\n[^1]: First.\n\n[^footnote-label]: Second.",
  "## footnote-label\n\nText with a <b>tag</b> and `code`.",
  `Before ![](${STORED}) after.\n\n![A fox](${STORED})\n\n![](https://example.com/far.png)`,
  "- [x] done\n- [ ] open\n\n1. one\n2. two\n\n> Quoted 🦊 text",
  "```ts\nconst a = 1;\nconst b = 2;\n```\n\n    indented\n\n---\n\n### Third ~~old~~ *new* **bold**",
  PASTED,
  "| a | b |\n|---|---|\n| 1 | [two](https://example.com) |\n\nLine  \nbreak https://example.com/x",
];

const FOLDED = {
  lineHeight: "20px",
  paddingTop: "0px",
  paddingBottom: "0px",
  getPropertyValue: () => "1",
};

class BrowserPart {
  observe(): void {}
  disconnect(): void {}
  get(): string {
    return "ltr";
  }
}

describe("the text a Highlight is anchored in", () => {
  const page = reactPage();
  const restore = keptGlobals([
    "Text",
    "HTMLElement",
    "ResizeObserver",
    "FormData",
    "getComputedStyle",
  ]);

  beforeAll(() => {
    const { Text, HTMLElement } = parseHTML("").window;
    const present = {
      Text,
      HTMLElement,
      ResizeObserver: BrowserPart,
      FormData: BrowserPart,
      getComputedStyle: () => FOLDED,
    };

    for (const [name, value] of Object.entries(present)) {
      Object.defineProperty(globalThis, name, { configurable: true, value });
    }

    Object.defineProperty(document, "fonts", {
      value: Object.assign(new EventTarget(), { ready: Promise.resolve() }),
    });
    Object.defineProperty(HTMLElement.prototype, "scrollHeight", {
      configurable: true,
      value: 500,
    });
  });

  afterAll(restore);

  it("is one text on the screen and on the server, with pictures loaded and failed", async () => {
    for (const text of POSTS) {
      const post = {
        text,
        targetKey: "post",
        language: "tr",
        spans: [],
        itemId: ITEM_ID,
        images: IMAGES,
        pasted: text === PASTED,
      };
      const { close } = await openOn(
        page,
        createElement(HighlightsContext, { value: HIGHLIGHTS }, createElement(PostText, post)),
      );
      const shown = () => projectDom(page.querySelector(".md") ?? page).text;
      const pictures = page.querySelectorAll("img");

      assert.equal(pictures.length, text.split(STORED).length - 1);
      assert.equal(shown(), projectText(text));
      assert.equal(page.querySelector(".md")?.getAttribute("lang"), "tr");

      for (const picture of pictures) picture.dispatchEvent(new window.Event("error"));

      await drawn();
      assert.equal(page.querySelector("img"), null);
      assert.equal(shown(), projectText(text));
      await close();
    }
  });
});
