import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { useActionFlow } from "../web/src/use-settings-action.ts";
import { useXTokenForm } from "../web/src/use-x-token-form.ts";
import type { XAction } from "../web/src/x-api-form.ts";
import { fetchXSettings } from "../web/src/x-api.ts";
import { behind, drawnHook } from "./hook-page.ts";
import { withFreshStorage } from "./note-storage.ts";
import { drawn, reactPage } from "./react-page.ts";

describe("the X token field", () => {
  const page = reactPage();

  withFreshStorage();

  it("keeps what was typed when the save is not confirmed", async (t) => {
    const { swap } = await behind(t);

    const loaded = await fetchXSettings();
    const view = { ...loaded, spend: { ...loaded.spend, token: "none" } } as const;
    const { form, close } = await drawnHook(page, () => {
      const { run } = useActionFlow<XAction>({
        reader: "failed",
        save: "failed",
        remove: "failed",
        verify: "failed",
        limits: "failed",
        check: "failed",
      });

      return useXTokenForm({
        view,
        patch: mock.fn(),
        refreshReader: mock.fn(),
        reload: mock.fn(),
        run,
        running: null,
      });
    });

    form().token.set("typed-x-token");
    await drawn();
    swap(() => Promise.reject(new TypeError("the answer was lost")));
    form().save();
    await drawn();
    await drawn();
    assert.equal(form().token.value, "typed-x-token");
    await close();
  });
});
