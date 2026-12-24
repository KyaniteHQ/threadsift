import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { TestContext } from "node:test";

import { fetchRestoreStatus } from "../web/src/restore-api.ts";
import { RESTORE_TEXT } from "../web/src/restore-text.ts";
import { component, givenElement } from "./component.ts";
import { instanceBehind } from "./hook-page.ts";
import { openOn, reactPage } from "./react-page.ts";
import type { RestoreScreen as Screen } from "./screens-owner.ts";

const { createElement } = await import("react");

const { RestoreScreen } = await component<{ RestoreScreen: typeof Screen }>(
  "../../test/screens-owner.ts",
);

describe("the Restore block of an upload this browser did not start", () => {
  const page = reactPage();

  const shownWith = async (t: TestContext, known: boolean) => {
    givenElement(t);

    const instance = await instanceBehind(t);
    const created = await instance.send("POST", "/api/restore", { bytes: 64, parts: 1 });

    assert.equal(created.status, 201);

    const view = await fetchRestoreStatus(new AbortController().signal);
    const restore = {
      view,
      refresh: () => Promise.resolve({ kind: "failed" } as const),
      loadFailed: false,
      progress: null,
      acting: null,
      result: null,
      known,
      choose: () => {},
      cancel: () => {},
      resume: () => {},
    };

    return openOn(page, createElement(RestoreScreen, { restore }));
  };

  const said = () => page.textContent.split(RESTORE_TEXT.unknownFile).length - 1;

  it("says so once and offers no file picker", async (t) => {
    const { close } = await shownWith(t, false);

    assert.equal(said(), 1);
    assert.equal(page.querySelectorAll("input[type=file]").length, 0);
    assert.ok(page.textContent.includes(RESTORE_TEXT.cancel));
    await close();
  });

  it("offers the file picker and says nothing for an upload it knows", async (t) => {
    const { close } = await shownWith(t, true);

    assert.equal(said(), 0);
    assert.ok(page.querySelector("input[type=file]"));
    await close();
  });
});
