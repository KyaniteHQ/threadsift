import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { useOffChoice } from "../web/src/use-off-choice.ts";
import { drawn, openOn, reactPage } from "./react-page.ts";

const { createElement } = await import("react");

function Choice({ off, press }: Readonly<{ off: boolean; press: () => void }>) {
  return createElement("button", useOffChoice(off, press));
}

describe("a Source choice that turns out to have no Items", () => {
  const page = reactPage();

  it("keeps the focus until the owner leaves it, does nothing on a press, and then takes no focus", async () => {
    const press = mock.fn();
    const choice = (off: boolean) => createElement(Choice, { off, press });

    const { draw, close } = await openOn(page, choice(false));

    const button = page.querySelector("button");

    assert.ok(button);

    const send = async (kind: string, active: Element | null = null) => {
      Object.defineProperty(document, "activeElement", { configurable: true, value: active });
      button.dispatchEvent(new window.Event(kind, { bubbles: true }));
      await drawn();
    };

    const state = () => [button.hasAttribute("disabled"), button.getAttribute("aria-disabled")];

    assert.deepEqual(state(), [false, null]);
    await send("focusin", button);
    await draw(choice(true));
    assert.deepEqual(state(), [false, "true"]);
    await send("click");
    assert.equal(press.mock.callCount(), 0);

    await send("focusout");
    assert.deepEqual(state(), [true, null]);

    await draw(choice(false));
    await send("click");
    assert.equal(press.mock.callCount(), 1);
    await close();
  });
});
