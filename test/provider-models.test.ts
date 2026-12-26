import assert from "node:assert/strict";

import { it, vi } from "vitest";

import { ModelListSchema } from "../src/core/contract/ai-settings-contract.ts";
import { Instance, SECRET_KEY } from "./instance.ts";

const PAGES: Readonly<Record<string, string | null>> = { "": "b", b: "c", c: null };

it("lists the models of every page that the Provider has", async (t) => {
  const instance = await Instance.start({ secretKey: SECRET_KEY });

  t.onTestFinished(() => instance.close());
  await instance.setUp();
  vi.spyOn(instance.core.ai, "request").mockImplementation((input) => {
    const after = new URL(new Request(input).url).searchParams.get("after_id") ?? "";
    const next = PAGES[after] ?? null;

    return Promise.resolve(
      Response.json({
        data: [{ id: `model-${after === "" ? "a" : after}` }],
        has_more: next !== null,
        last_id: next,
      }),
    );
  });

  const listed = await instance.read("POST", "/api/settings/ai/models", ModelListSchema, {
    provider: "anthropic",
    key: "a-key",
  });

  assert.equal(listed.kind, "listed");
  assert.deepEqual(listed.kind === "listed" ? listed.models.map(({ id }) => id) : [], [
    "model-a",
    "model-b",
    "model-c",
  ]);
});
