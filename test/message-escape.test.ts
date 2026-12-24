import assert from "node:assert/strict";
import { after, afterEach, before, describe, it, mock } from "node:test";

import { parseHTML } from "linkedom";

import { clearOnEscape } from "../web/src/clear-on-escape.ts";
import { escapeNewest } from "../web/src/message-escape.ts";
import { MESSAGES } from "../web/src/messages.ts";
import { keptGlobals } from "./kept-globals.ts";
import { closeMessages } from "./shown-messages.ts";

const { document } = parseHTML("<!doctype html><main></main>");

const above = { kind: "nothing" };

function press(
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
    preventDefault,
    ...event,
  });

  return preventDefault.mock.callCount() === 1;
}

const shown = () => MESSAGES.shown().map(({ key }) => key);

describe("Escape on a page that shows messages", () => {
  const restore = keptGlobals(["document"]);

  before(() => {
    Object.defineProperty(globalThis, "document", { configurable: true, value: document });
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
    assert.equal(press(), true);
    assert.equal(undo.mock.callCount(), 1);
    assert.deepEqual(shown(), ["old"]);
    assert.equal(press(), true);
    assert.deepEqual(shown(), []);
    assert.equal(press(), false);
  });

  it("closes a message whose button is not the way back, without pressing the button", () => {
    const run = mock.fn();

    MESSAGES.show("changed", { text: "changed", action: { label: "Delete", run } });
    press();
    assert.deepEqual(shown(), []);
    assert.equal(run.mock.callCount(), 0);
  });

  const taken = [
    ["a menu, a panel or a field that took it", () => press({ defaultPrevented: true })],
    ["the input method", () => press({ isComposing: true })],
    ["the held key of an earlier press", () => press({ repeat: true })],
    ["another key", () => press({ key: "Enter" })],
    ...[
      ["an open dialog", "dialog:modal"] as const,
      ["the open panel of a Highlight", "[popover=auto]:popover-open"] as const,
    ].map(
      ([taker, kind]) =>
        [
          taker,
          () => {
            above.kind = kind;

            return press();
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

  const fields = [
    ["with text", "dotwork", "Escape", false, true],
    ["without text", "", "Escape", false, false],
    ["with text at another key", "dotwork", "a", false, false],
    ["with text while the input method writes", "dotwork", "Escape", true, false],
  ] as const;

  for (const [field, value, key, isComposing, takes] of fields) {
    it(`${takes ? "clears" : "leaves"} a search field ${field}${takes ? " and takes the key from the message" : ""}`, () => {
      const [clear, preventDefault] = [mock.fn(), mock.fn()];

      clearOnEscape(
        { key, currentTarget: { value }, nativeEvent: { isComposing }, preventDefault },
        clear,
      );
      assert.equal(clear.mock.callCount(), takes ? 1 : 0);
      assert.equal(preventDefault.mock.callCount(), takes ? 1 : 0);
    });
  }
});
