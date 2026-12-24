import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { runnerImport } from "vite";

import type { useBudgetField as BudgetHook } from "../web/src/BudgetField.tsx";
import type { TokenFormFields as FormFields } from "../web/src/TokenFormFields.tsx";
import { useField } from "../web/src/use-form.ts";
import { useScopes } from "../web/src/use-token-create.ts";
import { keptGlobals } from "./kept-globals.ts";
import { drawn, openOn, reactPage } from "./react-page.ts";

const { createElement } = await import("react");

async function component<Module>(name: string): Promise<Module> {
  const path = fileURLToPath(new URL(`../web/src/${name}`, import.meta.url));

  return (await runnerImport<Module>(path, { configFile: false, logLevel: "error" })).module;
}

const { NODE_ENV } = process.env;

const { TokenFormFields } = await component<{ TokenFormFields: typeof FormFields }>(
  "TokenFormFields.tsx",
);

const { useBudgetField } = await component<{ useBudgetField: typeof BudgetHook }>(
  "BudgetField.tsx",
);

if (NODE_ENV === undefined) delete process.env["NODE_ENV"];

function Screen({ sending }: Readonly<{ sending: boolean }>) {
  const name = useField("typed");
  const scopes = useScopes();
  const budget = useBudgetField("5");

  return createElement(TokenFormFields, { name, scopes, budget, sending });
}

describe("the fields of a form while it sends its request", () => {
  const page = reactPage();

  it("accept no change, whatever the owner types or ticks", async (t) => {
    t.after(keptGlobals(["Element"]));
    Object.defineProperty(globalThis, "Element", { configurable: true, value: window.Element });

    const { draw, close } = await openOn(page, createElement(Screen, { sending: true }));
    const texts = [...page.querySelectorAll("input:not([type=checkbox])")];
    const boxes = [...page.querySelectorAll<HTMLInputElement>("input[type=checkbox]")];
    const ticked = boxes.map((box) => box.checked);

    assert.ok(texts.length >= 2);
    assert.ok(boxes.length >= 2);
    assert.deepEqual(
      texts.map((text) => text.hasAttribute("readOnly")),
      texts.map(() => true),
    );
    boxes[0]?.click();
    await drawn();
    assert.deepEqual(
      [...page.querySelectorAll<HTMLInputElement>("input[type=checkbox]")].map(
        (box) => box.checked,
      ),
      ticked,
    );
    await draw(createElement(Screen, { sending: false }));
    assert.deepEqual(
      [...page.querySelectorAll("input:not([type=checkbox])")].map((text) =>
        text.hasAttribute("readOnly"),
      ),
      texts.map(() => false),
    );
    await close();
  });
});
