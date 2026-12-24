import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { fileURLToPath } from "node:url";

import { runnerImport } from "vite";

import type { ChangeOwnerKeyForm as Form } from "../web/src/ChangeOwnerKeyForm.tsx";
import { instanceBehind } from "./hook-page.ts";
import { keptGlobals } from "./kept-globals.ts";
import { drawn, openOn, reactPage } from "./react-page.ts";
import { typeInto } from "./typing.ts";

const { createElement } = await import("react");

const path = fileURLToPath(new URL("../web/src/ChangeOwnerKeyForm.tsx", import.meta.url));

const { NODE_ENV } = process.env;

const { module } = await runnerImport<{ ChangeOwnerKeyForm: typeof Form }>(path, {
  configFile: false,
  logLevel: "error",
});

if (NODE_ENV === undefined) delete process.env["NODE_ENV"];

describe("the current owner key that was typed to change it", () => {
  const page = reactPage();

  it("stays in its field when the Instance refuses it", async (t) => {
    t.after(keptGlobals(["Element"]));
    Object.defineProperty(globalThis, "Element", { configurable: true, value: window.Element });
    await instanceBehind(t);

    const { close } = await openOn(
      page,
      createElement(module.ChangeOwnerKeyForm, { issued: mock.fn() }),
    );
    const input = page.querySelector<HTMLInputElement>("input[name=owner-key]");

    assert.ok(input);
    typeInto(input, "a-wrong-owner-key");
    await drawn();
    page
      .querySelector("form")
      ?.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await drawn();
    await drawn();
    assert.equal(
      page.querySelector<HTMLInputElement>("input[name=owner-key]")?.value,
      "a-wrong-owner-key",
    );
    await close();
  });
});
