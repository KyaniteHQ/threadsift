import assert from "node:assert/strict";

import { parseHTML } from "linkedom";
import { describe, it, onTestFinished, vi } from "vitest";

import { useExactCopy } from "../web/src/reader/exact-copy.ts";
import { openOn, reactPage } from "./react-page.ts";

const { createElement } = await import("react");

const SHOWN = "${a}$";

const EXACT = String.raw`$\{a\}$`;

describe("a copy in the Reader", () => {
  const page = reactPage();

  const copied = async (from: number, selectedFrom = "[data-target]") => {
    const { window } = parseHTML("");

    const globals = {
      HTMLElement: window.HTMLElement,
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
        "section",
        null,
        createElement("h1", null, "Title"),
        createElement(
          "div",
          { className: "md", "data-target": "post" },
          createElement("a", { href: "https://e.test/" }, createElement("mark", null, "Let")),
          " ",
          createElement("span", { "data-projection-ignore": "" }, "drawn"),
          createElement("span", { "data-exact": EXACT }, SHOWN),
          createElement("button", null, "Copy"),
        ),
      );
    };

    const { close } = await openOn(page, createElement(Reader));
    const body = page.querySelector("[data-target]");
    const start = page.querySelector(selectedFrom);

    assert.ok(body !== null && start !== null);

    let copiedNode = start;

    const range = {
      intersectsNode: () => true,
      selectNode: (node: Element) => {
        copiedNode = node.parentElement ?? node;
      },
      commonAncestorContainer: start,
      startContainer: from === 0 ? start : start.firstChild,
      startOffset: from,
      endContainer: start,
      cloneRange: () => range,
      cloneContents: () => {
        const contents = document.createDocumentFragment();
        contents.append(...copiedNode.cloneNode(true).childNodes);

        return contents;
      },
    };

    vi.stubGlobal("getSelection", () => ({
      isCollapsed: false,
      rangeCount: 1,
      getRangeAt: () => range,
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

  it("gives the exact formula and keeps the links, without what the Reader adds", async () => {
    assert.deepEqual(await copied(0), {
      data: {
        "text/plain": `Let ${EXACT}`,
        "text/html": `<a href="https://e.test/">Let</a> ${EXACT}`,
      },
      taken: true,
    });
  });

  it("gives the exact formula when the browser selects inside the formula", async () => {
    const { data } = await copied(0, "[data-exact]");

    const html = data["text/html"] ?? "";

    assert.ok(html.includes(EXACT), html);
    assert.ok(!html.includes(SHOWN), html);
  });

  it("is left to the browser when it holds only a part of a formula", async () => {
    assert.deepEqual(await copied(2, "[data-exact]"), { data: {}, taken: false });
  });
});
