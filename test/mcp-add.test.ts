import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { SavedItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { Instance } from "./instance.ts";
import { callBoth, connectBoth, createAgentToken, sameAsRest } from "./mcp-client.ts";
import type { Agents } from "./mcp-client.ts";
import { budgetOf, makeToken, xLink } from "./token-budget-fixtures.ts";

describe("an agent adds a link through /mcp as POST /api/items adds it", () => {
  let instance: Instance;
  let agents: Agents;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    agents = await connectBoth(
      instance,
      await createAgentToken(instance, "mcp add", ["read", "add", "digest"]),
    );
  });

  afterAll(async () => {
    await agents.legacy.close();
    await agents.modern.close();
    await instance.close();
  });

  it("adds a Link-only X Item that reads back as the HTTP API reads it, and adds the same link once", async () => {
    const link = "https://x.com/someone/status/2000000001";
    const [first, second] = await callBoth(agents, "add", { url: link });

    assert.equal(first?.isError, false);

    const added = SavedItemResponseSchema.parse(first?.body);
    const again = SavedItemResponseSchema.parse(second?.body);

    assert.equal(added.item.source, "x");
    assert.equal(added.url, `/items/${String(added.item.id)}`);
    assert.equal(again.item.id, added.item.id);

    await instance.settledItem(added.item.id);
    await sameAsRest(instance, agents, `/api/items/${String(added.item.id)}`, "read", {
      id: added.item.id,
    });

    const viaHttp = await instance.read("POST", "/api/items", SavedItemResponseSchema, {
      url: link,
    });

    assert.equal(viaHttp.item.id, added.item.id);
    assert.equal(viaHttp.url, added.url);
  });

  it("counts a link against the daily budget of the agent token, and refuses the next one", async () => {
    const token = await makeToken(instance, 1);
    const budgeted = await connectBoth(instance, token);

    try {
      const [first] = await callBoth(budgeted, "add", { url: xLink(71) });

      assert.equal(first?.isError, false);
      assert.equal((await budgetOf(instance, token.id)).added, 1);
      assert.deepEqual(
        (await callBoth(budgeted, "add", { url: xLink(72) })).map(({ isError }) => isError),
        [true, true],
      );
    } finally {
      await budgeted.legacy.close();
      await budgeted.modern.close();
    }
  });
});
