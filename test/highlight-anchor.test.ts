import assert from "node:assert/strict";

import { parseHTML } from "linkedom";
import { describe, it, onTestFinished } from "vitest";
import { z } from "zod";

import { codePointCount } from "../src/core/contract/code-points.ts";
import {
  anchorIn,
  CONTEXT_CODE_POINTS,
  selectorAt,
  selectorHolds,
} from "../src/core/contract/highlight-anchor.ts";
import { HighlightResponseSchema } from "../src/core/contract/highlight-contract.ts";
import { projectText } from "../src/core/contract/text-projection.ts";
import { projectDom } from "../web/src/reader/dom-projection.ts";
import { draftOf } from "../web/src/reader/highlight-draft.ts";
import { selectorIn } from "./highlight-selector.ts";
import { Instance } from "./instance.ts";
import { keptGlobals } from "./kept-globals.ts";
import { paste } from "./library-fixtures.ts";

const PASSAGE = "check the copy";

it("finds a passage again at its place counted in whole characters, also after emoji", () => {
  const selector = selectorIn(`First ${PASSAGE}.`, PASSAGE);

  assert.deepEqual(anchorIn(`😀😀 Then ${PASSAGE}.`, selector), { status: "attached", start: 8 });
  assert.deepEqual(anchorIn(`😀 ${PASSAGE}. First ${PASSAGE}.`, selector), {
    status: "attached",
    start: 24,
  });
  assert.deepEqual(anchorIn("Other words.", selector), { status: "gone" });
});

const LETTERS = ["a", "A", " ", "\n", "e\u0301", "\u{1F600}"];

const BLOCKS = [
  ...LETTERS,
  ...LETTERS.flatMap((first) => LETTERS.map((second) => first + second)),
  ...["a", "b", "\u{1F600}"].flatMap((first) =>
    ["a", "b", "\u{1F600}"].flatMap((second) => ["a", "b"].map((third) => first + second + third)),
  ),
];

const LENGTHS = [1, 2, 5, CONTEXT_CODE_POINTS + 8, 2 * CONTEXT_CODE_POINTS + 8];

function misplaced(text: string, start: number, length: number): boolean {
  const selector = selectorAt(text, start, length);

  if (selector === null) return true;

  const found = anchorIn(text, selector);

  return (
    !selectorHolds(text, selector, start) || found.status !== "attached" || found.start !== start
  );
}

const PARAGRAPH = "The copy of a live database can tear, and the reader then sees half of it. 😀";

const PHRASES = [PARAGRAPH, "The copy", "a live database can tear, and the reader then sees half"];

const REPEATING = Array.from({ length: 5 }, () => PARAGRAPH).join("\n\n");

function placesOf(text: string, phrase: string): ReadonlyArray<number> {
  const places: Array<number> = [];

  for (let at = text.indexOf(phrase); at !== -1; at = text.indexOf(phrase, at + 1)) places.push(at);

  return places;
}

describe("a passage of an unchanged text keeps its place, also where the text repeats itself", () => {
  it("in the anchor of the contract", () => {
    const moved = BLOCKS.flatMap((block) => {
      const text = block.repeat(40);
      const points = Array.from(text).length;

      return [0, 1, 33, 40, points - 2 * CONTEXT_CODE_POINTS - 10, points - 5].flatMap((start) =>
        LENGTHS.filter((length) => start >= 0 && start + length <= points).flatMap((length) =>
          misplaced(text, start, length)
            ? [`${JSON.stringify(block)} repeated, ${length} at ${start}`]
            : [],
        ),
      );
    });

    assert.deepEqual(moved.slice(0, 8), []);
  });

  it("when the page is saved again", async () => {
    const instance = await Instance.start();

    onTestFinished(() => instance.close());
    await instance.setUp();

    const id = await paste(instance, "repeating", { title: "Repeating", postText: REPEATING });
    const { postText, highlights } = await instance.detail(id);
    const shown = projectText(postText ?? "");
    const kept = new Map<number, number>();

    for (const phrase of PHRASES) {
      for (const at of placesOf(shown, phrase)) {
        const created = await instance.send("POST", `/api/items/${String(id)}/highlights`, {
          target: { kind: "post" },
          revision: highlights.revisions.post,
          selector: selectorIn(shown, phrase, at),
        });

        assert.equal(created.status, 201, created.body);
        kept.set(
          HighlightResponseSchema.parse(JSON.parse(created.body)).highlight.id,
          codePointCount(shown, at),
        );
      }
    }

    assert.equal(kept.size, 3 * 5);
    await paste(instance, "repeating", {
      title: "Repeating",
      postText: `${REPEATING}\n\nWords that came later.`,
    });

    const after = await instance.detail(id);

    assert.match(after.postText ?? "", /came later/u, "the page is saved again");
    assert.deepEqual(
      new Map(
        after.highlights.items.map((each) => [
          each.id,
          each.status === "attached" ? each.start : null,
        ]),
      ),
      kept,
    );
  });

  it("when the owner selects it in the Reader", () => {
    const restore = keptGlobals(["Text", "Element", "HTMLElement"]);
    const window = parseHTML("<!doctype html><main></main>");

    onTestFinished(restore);

    for (const name of ["Text", "Element", "HTMLElement"] as const) {
      Object.defineProperty(globalThis, name, { configurable: true, value: window[name] });
    }

    const body = window.document.createElement("div");

    body.className = "md";
    body.dataset["target"] = "#post";
    body.innerHTML = Array.from({ length: 5 }, () => `<p>${PARAGRAPH}</p>`).join("");

    const shown = projectDom(body).text;
    const texts = Array.from(body.querySelectorAll("p"), (paragraph) => paragraph.firstChild);

    for (const phrase of PHRASES) {
      const drafted = texts.map((node) => {
        const at = (node?.textContent ?? "").indexOf(phrase);
        const range = {
          startContainer: node,
          startOffset: at,
          endContainer: node,
          endOffset: at + phrase.length,
          intersectsNode: (other: unknown) => other === node,
          cloneRange: () => range,
        };
        const selection = { rangeCount: 1, isCollapsed: false, getRangeAt: () => range };

        return draftOf(z.custom<Selection>().parse(selection))?.selector.hint;
      });

      assert.deepEqual(
        drafted,
        placesOf(shown, phrase).map((at) => codePointCount(shown, at)),
        phrase,
      );
    }
  });
});

const AROUND = `
  <h1>Words above</h1>
  <div class="md" data-target="#post"><p>First words.</p><div><pre><code>a = 1
b = 2</code></pre><button>Show all 30 lines</button></div><p>Last words.</p></div>
  <div popover="auto"><p>Copied</p></div>
  <button>Show full comment</button>
  <p hidden>Hidden words</p>
  <div class="md" data-target="3000000000000000011"><p>A reply.</p></div>
  <h2>Words below</h2>`;

type Point = readonly [node: Node, offset: number];

function placesIn(root: Node) {
  const places = new Map<Node, { readonly from: number; readonly to: number }>();
  let at = 0;

  const visit = (node: Node): void => {
    const from = (at += 1);

    node.childNodes.forEach(visit);
    at += 1;
    places.set(node, { from, to: at });
  };

  visit(root);

  return (node: Node) => places.get(node) ?? { from: 0, to: 0 };
}

function selectionIn(root: Element, start: Point, end: Point): Selection {
  const placeOf = placesIn(root);

  const pointAt = ([node, offset]: Point): number => {
    if (node instanceof Text) return placeOf(node).from + offset / node.length;

    const child = node.childNodes[offset];

    return child === undefined ? placeOf(node).to - 0.5 : placeOf(child).from - 0.5;
  };

  const range = {
    commonAncestorContainer: root,
    startContainer: start[0],
    startOffset: start[1],
    endContainer: end[0],
    endOffset: end[1],
    cloneRange: () => ({ ...range }),
    setStart(node: Node, offset: number) {
      Object.assign(this, { startContainer: node, startOffset: offset });
    },
    setEnd(node: Node, offset: number) {
      Object.assign(this, { endContainer: node, endOffset: offset });
    },
    intersectsNode(node: Node) {
      const { from, to } = placeOf(node);

      return (
        from - 0.5 < pointAt([this.endContainer, this.endOffset]) &&
        to + 0.5 > pointAt([this.startContainer, this.startOffset])
      );
    },
  };

  return z
    .custom<Selection>()
    .parse({ rangeCount: 1, isCollapsed: false, getRangeAt: () => range });
}

it("drafts the words of one text where the selection ends outside it, and refuses other words", () => {
  const restore = keptGlobals(["Text", "Element", "HTMLElement", "NodeFilter", "document"]);
  const window = parseHTML(`<!doctype html><main>${AROUND}</main>`);
  const { document } = window;
  const given = {
    Text: window.Text,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    NodeFilter: { SHOW_TEXT: 4 },
    document,
  };

  onTestFinished(restore);

  for (const [name, value] of Object.entries(given)) {
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }

  Object.assign(window.HTMLElement.prototype, {
    checkVisibility(this: Element) {
      return this.closest("[hidden]") === null;
    },
  });
  onTestFinished(() => {
    Reflect.deleteProperty(window.HTMLElement.prototype, "checkVisibility");
  });

  const main = document.querySelector("main");

  assert.ok(main);

  const at = (selector: string): Node => {
    const found = main.querySelector(selector);

    assert.ok(found, selector);

    return found;
  };
  const wordsOf = (selector: string): Node => at(selector).firstChild ?? at(selector);
  const drafted = (start: Point, end: Point) => {
    const draft = draftOf(selectionIn(main, start, end));

    return draft === null ? null : [draft.target.kind, draft.selector.exact];
  };

  const above = wordsOf("h1");
  const first = wordsOf(".md p");
  const last = wordsOf(".md p:last-child");
  const replied = at(".md[data-target^='3'] p");
  const reply = replied.firstChild ?? replied;

  assert.deepEqual(drafted([last, 0], [replied, 0]), ["post", "Last words."]);
  assert.deepEqual(drafted([above, "Words above".length], [first, 5]), ["post", "First"]);
  assert.deepEqual(drafted([last, "Last words.".length], [reply, 7]), ["comment", "A reply"]);
  assert.deepEqual(drafted([first, 6], [last, 4]), ["post", "words.\na = 1\nb = 2\nLast"]);
  assert.deepEqual(drafted([first, 6], [wordsOf("pre + button"), 4]), [
    "post",
    "words.\na = 1\nb = 2",
  ]);
  assert.equal(drafted([above, 0], [at(".md p"), 0]), null);
  assert.equal(drafted([above, 6], [first, 5]), null);
  assert.equal(drafted([reply, 0], [wordsOf("h2"), 5]), null);
  assert.equal(drafted([last, 0], [reply, 7]), null);
});
