import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { BudgetEdit as Edit } from "../web/src/BudgetEdit.tsx";
import type { useBudgetField as BudgetHook } from "../web/src/BudgetField.tsx";
import type { TokenFormFields as FormFields } from "../web/src/TokenFormFields.tsx";
import { useField } from "../web/src/use-form.ts";
import { useScopes } from "../web/src/use-token-create.ts";
import { component, givenElement } from "./component.ts";
import { drawn, openOn, reactPage } from "./react-page.ts";

const { createElement } = await import("react");

const { TokenFormFields } = await component<{ TokenFormFields: typeof FormFields }>(
  "TokenFormFields.tsx",
);

const { BudgetEdit } = await component<{ BudgetEdit: typeof Edit }>("BudgetEdit.tsx");

const { useBudgetField } = await component<{ useBudgetField: typeof BudgetHook }>(
  "BudgetField.tsx",
);

function Screen({ sending }: Readonly<{ sending: boolean }>) {
  const name = useField("typed");
  const scopes = useScopes();
  const budget = useBudgetField("5");

  return createElement(TokenFormFields, { name, scopes, budget, sending });
}

describe("the fields of a form while it sends its request", () => {
  const page = reactPage();

  it("accept no change, whatever the owner types or ticks", async (t) => {
    givenElement(t);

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

  it("keeps the Daily budget editor read-only while its change is sent", async (t) => {
    givenElement(t);

    const token = {
      id: 1,
      name: "Reader",
      scopes: ["read"],
      createdAt: 1,
      lastUsedAt: null,
      budget: { kind: "unlimited", added: 0 },
      botInstall: false,
    } as const;
    const props = { token, failed: false, save: () => {}, cancel: () => {} };
    const { draw, close } = await openOn(
      page,
      createElement(BudgetEdit, { ...props, saving: true }),
    );
    const field = () => page.querySelector("input");

    assert.equal(field()?.hasAttribute("readOnly"), true);
    await draw(createElement(BudgetEdit, { ...props, saving: false }));
    assert.equal(field()?.hasAttribute("readOnly"), false);
    await close();
  });
});
