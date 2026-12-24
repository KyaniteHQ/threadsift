import assert from "node:assert/strict";
import { after, afterEach, before, describe, it, mock } from "node:test";

import { parseHTML } from "linkedom";

import { escapeNewest } from "../web/src/message-escape.ts";
import { MESSAGES } from "../web/src/messages.ts";
import { keptGlobals } from "./kept-globals.ts";
import { closeMessages } from "./shown-messages.ts";

const { document, HTMLInputElement, HTMLSelectElement } = parseHTML(
  `<!doctype html><main><button></button><input type="search" id="empty"><input type="search" id="typed" value="dotwork"><input id="link" value="https://"><select></select></main>`,
);

const PLACES = { document, HTMLInputElement, HTMLSelectElement };

const above = { kind: "nothing" };

function press(
  selector: string,
  event: Readonly<{
    repeat?: true;
    isComposing?: true;
    defaultPrevented?: true;
    key?: string;
  }> = {},
) {
  const preventDefault = mock.fn();

  escapeNewest({
    key: "Escape",
    repeat: false,
    isComposing: false,
    defaultPrevented: false,
    target: document.documentElement.querySelector(selector),
    preventDefault,
    ...event,
  });

  return preventDefault.mock.callCount() === 1;
}

const shown = () => MESSAGES.shown().map(({ key }) => key);

describe("Escape on a page that shows messages", () => {
  const restore = keptGlobals(Object.keys(PLACES));

  before(() => {
    for (const [name, value] of Object.entries(PLACES)) {
      Object.defineProperty(globalThis, name, { configurable: true, value });
    }
    mock.method(document, "querySelector", (selector: string) =>
      selector.includes(above.kind) ? document.documentElement : null,
    );
  });

  afterEach(() => {
    above.kind = "nothing";
    closeMessages();
  });

  after(() => {
    mock.restoreAll();
    restore();
  });

  it("acts on the newest message, one at each press", () => {
    const undo = mock.fn();

    MESSAGES.show("old", { text: "old" });
    MESSAGES.show("undone", { text: "new", action: { label: "Undo", run: undo, onEscape: true } });
    assert.equal(press("main"), true);
    assert.equal(undo.mock.callCount(), 1);
    assert.deepEqual(shown(), ["old"]);
    assert.equal(press("main"), true);
    assert.deepEqual(shown(), []);
    assert.equal(press("main"), false);
  });

  it("closes a message whose button is not the way back, without pressing the button", () => {
    const run = mock.fn();

    MESSAGES.show("changed", { text: "changed", action: { label: "Delete", run } });
    press("button");
    assert.deepEqual(shown(), []);
    assert.equal(run.mock.callCount(), 0);
  });

  const free = ["button", "#empty", "#link"];

  for (const place of free) {
    it(`acts from ${place}`, () => {
      MESSAGES.show("one", { text: "one" });
      assert.equal(press(place), true);
      assert.deepEqual(shown(), []);
    });
  }

  const taken = [
    ["a search field with text", () => press("#typed")],
    ["a select", () => press("select")],
    ["a menu, a panel or a field that took it", () => press("main", { defaultPrevented: true })],
    ["the input method", () => press("#empty", { isComposing: true })],
    ["the held key of an earlier press", () => press("main", { repeat: true })],
    ["another key", () => press("main", { key: "Enter" })],
    ...[
      ["an open dialog", "dialog:modal"] as const,
      ["the open panel of a Highlight", "[popover=auto]:popover-open"] as const,
    ].map(
      ([taker, kind]) =>
        [
          taker,
          () => {
            above.kind = kind;

            return press("main");
          },
        ] as const,
    ),
  ] as const;

  for (const [taker, presses] of taken) {
    it(`leaves the message alone when the key belongs to ${taker}`, () => {
      MESSAGES.show("one", { text: "one" });
      assert.equal(presses(), false);
      assert.deepEqual(shown(), ["one"]);
    });
  }
});
