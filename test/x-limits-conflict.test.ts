import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { fileURLToPath } from "node:url";

import { runnerImport } from "vite";

import { useActionFlow } from "../web/src/use-settings-action.ts";
import type { XAction } from "../web/src/x-api-form.ts";
import { fetchXSettings } from "../web/src/x-api.ts";
import type { XLimitForm as Form } from "../web/src/XLimitForm.tsx";
import { instanceBehind } from "./hook-page.ts";
import { keptGlobals } from "./kept-globals.ts";
import { drawn, openOn, reactPage } from "./react-page.ts";
import { typeInto } from "./typing.ts";

const { createElement } = await import("react");

const path = fileURLToPath(new URL("../web/src/XLimitForm.tsx", import.meta.url));

const { NODE_ENV } = process.env;

const { module } = await runnerImport<{ XLimitForm: typeof Form }>(path, {
  configFile: false,
  logLevel: "error",
});

if (NODE_ENV === undefined) delete process.env["NODE_ENV"];

const FAILED = { reader: "", save: "", remove: "", verify: "", limits: "", check: "" } as const;

describe("the X limits that were typed", () => {
  const page = reactPage();

  it("stay in their fields when another tab changed the limits first", async (t) => {
    t.after(keptGlobals(["Element"]));
    Object.defineProperty(globalThis, "Element", { configurable: true, value: window.Element });

    const instance = await instanceBehind(t);
    const view = await fetchXSettings();
    const { spend } = view;
    const patch = mock.fn();
    const other = await instance.send("PUT", "/api/settings/x-api/limits", {
      itemLimitMicros: spend.itemLimitMicros,
      dayLimitMicros: spend.dayLimitMicros,
      checkLimitMicros: spend.checkLimitMicros + 10_000,
      previous: {
        itemLimitMicros: spend.itemLimitMicros,
        dayLimitMicros: spend.dayLimitMicros,
        checkLimitMicros: spend.checkLimitMicros,
      },
    });

    assert.equal(other.status, 200);

    function Screen() {
      const { run } = useActionFlow<XAction>(FAILED);

      return createElement(module.XLimitForm, {
        view,
        patch,
        run,
        running: null,
        reload: mock.fn(),
        refreshReader: () => Promise.resolve(null),
      });
    }

    const { close } = await openOn(page, createElement(Screen));
    const item = page.querySelector<HTMLInputElement>("input[name=itemLimit]");

    assert.ok(item);
    typeInto(item, "0.5");
    await drawn();
    page
      .querySelector("form")
      ?.dispatchEvent(new window.Event("submit", { bubbles: true, cancelable: true }));
    await drawn();
    await drawn();
    assert.equal(patch.mock.callCount(), 1);
    assert.equal(page.querySelector<HTMLInputElement>("input[name=itemLimit]")?.value, "0.5");
    await close();
  });

  it("are read-only while they are being saved", async (t) => {
    t.after(keptGlobals(["Element"]));
    Object.defineProperty(globalThis, "Element", { configurable: true, value: window.Element });

    await instanceBehind(t);

    const view = await fetchXSettings();

    function Screen({ running }: Readonly<{ running: XAction | null }>) {
      const { run } = useActionFlow<XAction>(FAILED);

      return createElement(module.XLimitForm, {
        view,
        patch: mock.fn(),
        run,
        running,
        reload: mock.fn(),
        refreshReader: () => Promise.resolve(null),
      });
    }

    const { draw, close } = await openOn(page, createElement(Screen, { running: "limits" }));
    const fields = () =>
      [...page.querySelectorAll("input")].map((each) => each.hasAttribute("readOnly"));

    assert.deepEqual(fields(), [true, true, true]);
    await draw(createElement(Screen, { running: null }));
    assert.deepEqual(fields(), [false, false, false]);
    await close();
  });
});
