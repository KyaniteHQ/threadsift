import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { fileURLToPath } from "node:url";

import { runnerImport } from "vite";

import type { ChoiceGroup as Group } from "../web/src/FilterGroups.tsx";
import { drawn, openOn, reactPage } from "./react-page.ts";

const { createElement } = await import("react");

async function component<Module>(name: string): Promise<Module> {
  const path = fileURLToPath(new URL(`../web/src/${name}`, import.meta.url));

  return (await runnerImport<Module>(path, { configFile: false, logLevel: "error" })).module;
}

const { NODE_ENV } = process.env;

const { ChoiceGroup } = await component<{ ChoiceGroup: typeof Group }>("FilterGroups.tsx");

if (NODE_ENV === undefined) delete process.env["NODE_ENV"];

const press = mock.fn();

const choice = (count: number) =>
  createElement(ChoiceGroup<"other">, {
    facet: "source",
    choices: [{ key: "other", label: "Other", count }],
    chosen: null,
    pick: press,
  });

describe("a choice that turns out to have no Items", () => {
  const page = reactPage();

  it("keeps the focus until the owner leaves it, does nothing on a press, and then takes no focus", async () => {
    press.mock.resetCalls();

    const { draw, close } = await openOn(page, choice(1));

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
    await draw(choice(0));
    assert.deepEqual(state(), [false, "true"]);
    await send("click");
    assert.equal(press.mock.callCount(), 0);

    await send("focusout");
    assert.deepEqual(state(), [true, null]);

    await draw(choice(1));
    await send("click");
    assert.equal(press.mock.callCount(), 1);
    await close();
  });
});
