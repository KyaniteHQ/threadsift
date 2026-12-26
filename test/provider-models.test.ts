import assert from "node:assert/strict";

import { it, vi } from "vitest";

import { ModelListSchema } from "../src/core/contract/ai-settings-contract.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { listening } from "./loopback-server.ts";

const PAGES: Readonly<Record<string, string | null>> = { "": "b", b: "c", c: null };

it("lists the models of every page that the Provider has", async (t) => {
  const instance = await Instance.start({ secretKey: SECRET_KEY });

  t.onTestFinished(() => instance.close());
  await instance.setUp();

  const provider = await listening((request) => {
    const after = new URL(request.url).searchParams.get("after_id") ?? "";
    const next = PAGES[after] ?? null;

    return Response.json({
      data: [{ id: `model-${after === "" ? "a" : after}` }],
      has_more: next !== null,
      last_id: next,
    });
  });

  t.onTestFinished(provider.stop);
  vi.spyOn(instance.core.ai, "request").mockImplementation((input) =>
    fetch(`${provider.url}${new URL(new Request(input).url).search}`),
  );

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
