import assert from "node:assert/strict";

import { parseHTML } from "linkedom";
import { describe, it, onTestFinished, vi } from "vitest";

import { useExactCopy, withExactParts } from "../web/src/reader/exact-copy.ts";
import { openOn, reactPage } from "./react-page.ts";

const { createElement } = await import("react");

const SHOWN = "${a}$";

const EXACT = String.raw`$\{a\}$`;

const FORMULA = { text: SHOWN, exact: EXACT, line: 0 };

describe("the words of a selection with formulas", () => {
  it("are exact in each formula, across the line breaks of the browser, and nowhere else", () => {
    assert.equal(
      withExactParts(`Code ${SHOWN} and \n${SHOWN}\n,\n\n$$ {b \\ c} $$`, [
        { text: "Code ", line: 0 },
        { text: SHOWN, line: 0 },
        { text: " and ", line: 0 },
        FORMULA,
        { text: ",", line: 0 },
        { text: "$$\n{b \\\nc}\n$$", exact: String.raw`$$ \{b \\ c\} $$`, line: 1 },
      ]),
      `Code ${SHOWN} and ${EXACT},\n\n$$ \\{b \\\\ c\\} $$`,
    );
  });

  it("lose only the line breaks that a browser puts around a formula within a line", () => {
    const space = { text: " ", line: 0 };
    const formula = { text: "$x$", exact: "$x$", line: 0 };
    const parts = [
      { text: "In (", line: 0 },
      formula,
      { text: ") and", line: 0 },
      space,
      formula,
      space,
      formula,
      { text: "\n", line: 1 },
      { ...formula, line: 2 },
      { text: " ends.", line: 2 },
      { ...formula, line: 3 },
      { text: "\n", line: 3 },
      { text: "Last", line: 4 },
    ];

    assert.equal(
      withExactParts("In (\n$x$\n) and \n$x$\n \n$x$\n\n$x$\nends.\n$x$\nLast", parts),
      "In ($x$) and $x$ $x$\n\n$x$ ends.\n$x$\nLast",
    );
  });

  it("stay as the browser gives them when its words do not hold each formula once", () => {
    const shown = `${SHOWN} of a label and ${SHOWN}`;

    assert.equal(withExactParts(shown, [FORMULA]), shown);
  });
});

describe("a copy in the Reader", () => {
  const page = reactPage();

  const copied = async (shown: string) => {
    const { window } = parseHTML("");

    const globals = {
      HTMLElement: window.HTMLElement,
      HTMLAnchorElement: window.HTMLAnchorElement,
      HTMLImageElement: window.HTMLImageElement,
      HTMLInputElement: window.HTMLInputElement,
      HTMLTextAreaElement: window.HTMLTextAreaElement,
      Text: window.Text,
      Element: window.Element,
    };

    for (const [name, value] of Object.entries(globals)) vi.stubGlobal(name, value);

    onTestFinished(() => {
      vi.unstubAllGlobals();
    });

    const Reader = () => {
      useExactCopy();

      return createElement(
        "p",
        null,
        createElement("a", { href: "https://e.test/", className: "link" }, "Let"),
        " ",
        createElement("span", { "data-projection-ignore": "" }, "drawn"),
        createElement(
          "span",
          { className: "box" },
          createElement("div", null, createElement("span", { "data-exact": EXACT }, SHOWN)),
        ),
        " be",
        createElement("span", { className: "away" }, "a closed page"),
        createElement("button", null, "Copy"),
      );
    };

    const { close } = await openOn(page, createElement(Reader));
    const range = {
      intersectsNode: () => true,
      commonAncestorContainer: page.querySelector("p"),
      startContainer: page,
      endContainer: page,
    };

    vi.stubGlobal("getComputedStyle", ({ className, localName }: HTMLElement) => ({
      display: className === "box" ? "inline-flex" : localName === "div" ? "block" : "inline",
      visibility: className === "away" ? "hidden" : "visible",
    }));
    vi.stubGlobal("getSelection", () => ({
      isCollapsed: false,
      rangeCount: 1,
      getRangeAt: () => range,
      toString: () => shown,
    }));

    const data = new Map<string, string>();
    const event = new window.Event("copy", { bubbles: true, cancelable: true });

    Object.assign(event, {
      clipboardData: { setData: (type: string, words: string) => data.set(type, words) },
    });
    page.dispatchEvent(event);
    await close();

    return { data: Object.fromEntries(data), taken: event.defaultPrevented };
  };

  it("gives the exact formula and keeps the links, without what is not selected", async () => {
    assert.deepEqual(await copied(`Let \n${SHOWN}\n be`), {
      data: {
        "text/plain": `Let ${EXACT} be`,
        "text/html": `<a href="https://e.test/">Let</a> <span><div>${EXACT}</div></span> be`,
      },
      taken: true,
    });
  });

  it("is left to the browser when it holds no whole formula", async () => {
    assert.deepEqual(await copied("Let"), { data: {}, taken: false });
  });
});
