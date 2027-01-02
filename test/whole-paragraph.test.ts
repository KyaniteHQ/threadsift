import assert from "node:assert/strict";

import { parseHTML } from "linkedom";
import { describe, expect, it, onTestFinished, vi } from "vitest";

import { formulaLine, watchTripleClicks } from "../web/src/reader/whole-paragraph.ts";

const FORMULA = '<span class="sxw formula"><span>$x$</span></span>';

const DISPLAYED = new Map([
  ["P", "block"],
  ["UL", "block"],
  ["LI", "list-item"],
]);

function lineFrom(html: string, place: (paragraph: Element) => readonly [Node | null, number]) {
  const { window, document } = parseHTML(`<main>${html}</main>`);

  vi.stubGlobal("Element", window.Element);
  vi.stubGlobal("getComputedStyle", ({ tagName, className }: Element) => ({
    display: className.includes("formula-block") ? "block" : (DISPLAYED.get(tagName) ?? "inline"),
  }));
  onTestFinished(() => {
    vi.unstubAllGlobals();
  });

  const paragraph = document.querySelector("main > p, li");

  assert.ok(paragraph);

  const [startContainer, startOffset] = place(paragraph);

  assert.ok(startContainer);

  const line = formulaLine(paragraph, { startContainer, startOffset });

  if (line === null) return null;

  const nodes: ReadonlyArray<Node> = Array.from(paragraph.childNodes);

  return nodes
    .slice(nodes.indexOf(line.first), nodes.indexOf(line.last) + 1)
    .map(({ textContent }) => textContent)
    .join("");
}

const inFirstText = (paragraph: Element) => [paragraph.firstChild, 0] as const;

describe("a triple-click on a paragraph with a formula", () => {
  it("takes the whole paragraph from a start before, in and after the formula", () => {
    const html = `<p>Let <em>the</em> ${FORMULA} be.</p>`;
    const starts = [
      inFirstText,
      (paragraph: Element) => [paragraph.querySelector("em")?.firstChild ?? null, 1] as const,
      (paragraph: Element) =>
        [paragraph.querySelector(".formula > span")?.firstChild ?? null, 0] as const,
      (paragraph: Element) => [paragraph.lastChild, 1] as const,
    ];

    for (const start of starts) assert.equal(lineFrom(html, start), "Let the $x$ be.");
  });

  it("takes it when the browser starts at the paragraph and not at its text", () => {
    assert.equal(
      lineFrom(`<p>Let ${FORMULA} be.</p>`, (paragraph) => [paragraph, 2]),
      "Let $x$ be.",
    );
  });

  it("stops at a line break, a nested list and a formula on its own line", () => {
    const drawnBlock = FORMULA.replace("formula", "formula formula-block");

    assert.equal(lineFrom(`<p>One ${FORMULA}<br>two</p>`, inFirstText), "One $x$");
    assert.equal(
      lineFrom(`<ul><li>item ${FORMULA}<ul><li>nested</li></ul></li></ul>`, inFirstText),
      "item $x$",
    );
    assert.equal(lineFrom(`<p>a ${FORMULA} b${drawnBlock}c</p>`, inFirstText), "a $x$ b");
  });

  it("is left to the browser where a line break stands inside an emphasis", () => {
    assert.equal(lineFrom(`<p>a <em>${FORMULA}<br>b</em> c</p>`, inFirstText), null);
  });

  it("is left to the browser where the line holds no formula", () => {
    assert.equal(lineFrom("<p>Plain words.</p>", inFirstText), null);
    assert.equal(
      lineFrom(`<p>One ${FORMULA}<br>two</p>`, (paragraph) => [paragraph.lastChild, 0]),
      null,
    );
  });

  it.for([
    ["a third click of a mouse", 3, "mouse", 2, 1],
    ["a second click", 2, "mouse", 0, 0],
    ["a drag after the third press", 3, "mouse", 40, 0],
    ["a third tap of a finger", 3, "touch", 0, 0],
  ] as const)("hears %s: %s %s %s", ([, detail, pointerType, moved, times]) => {
    const { window, document } = parseHTML("<main><p>Words.</p></main>");
    const select = vi.fn<(target: Element) => void>();

    vi.stubGlobal("Element", window.Element);
    vi.stubGlobal("document", document);
    onTestFinished(() => {
      vi.unstubAllGlobals();
    });

    const stop = watchTripleClicks(select);
    const words = document.querySelector("p");

    const fire = (type: string, facts: Readonly<Record<string, number | string>>) =>
      words?.dispatchEvent(Object.assign(new window.Event(type, { bubbles: true }), facts));

    fire("pointerdown", { pointerType, clientX: 10, clientY: 10 });
    fire("click", { detail, clientX: 10 + moved, clientY: 10 });
    stop();
    fire("click", { detail, clientX: 10, clientY: 10 });
    expect(select).toHaveBeenCalledTimes(times);
  });
});
