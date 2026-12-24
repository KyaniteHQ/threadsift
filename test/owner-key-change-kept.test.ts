import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import type { ChangeOwnerKeyForm as KeyForm } from "../web/src/ChangeOwnerKeyForm.tsx";
import { component, givenElement } from "./component.ts";
import { behind } from "./hook-page.ts";
import { drawn, openOn, reactPage } from "./react-page.ts";
import { typeInto } from "./typing.ts";
import { until } from "./until.ts";

const { createElement } = await import("react");

const { ChangeOwnerKeyForm: Form } = await component<{ ChangeOwnerKeyForm: typeof KeyForm }>(
  "ChangeOwnerKeyForm.tsx",
);

describe("the current owner key that was typed to change it", () => {
  const page = reactPage();

  it("stays in its field when the Instance refuses it", async (t) => {
    givenElement(t);
    const { instance, swap } = await behind(t);
    const held = Promise.withResolvers<void>();

    swap(async (path, init) => {
      await held.promise;

      return instance.request(path, init);
    });

    const { close } = await openOn(page, createElement(Form, { issued: mock.fn() }));
    const input = page.querySelector<HTMLInputElement>("input[name=owner-key]");

    assert.ok(input);
    typeInto(input, "a-wrong-owner-key");
    await drawn();
    page
      .querySelector("form")
      ?.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await drawn();
    assert.equal(
      page.querySelector<HTMLInputElement>("input[name=owner-key]")?.hasAttribute("readOnly"),
      true,
    );
    held.resolve();
    await until(
      () =>
        page.querySelector<HTMLInputElement>("input[name=owner-key]")?.hasAttribute("readOnly") ===
        false,
    );
    assert.equal(
      page.querySelector<HTMLInputElement>("input[name=owner-key]")?.value,
      "a-wrong-owner-key",
    );
    await close();
  });
});
