import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { changeBudget, revokeToken } from "../src/features/access/core/tokens.ts";
import { createAgentToken } from "./agent-token.ts";
import { Instance } from "./instance.ts";
import type { Json } from "./instance.ts";
import { budgetOf } from "./token-budget-fixtures.ts";

describe("the owner sets each agent token's daily budget when making it and afterwards", () => {
  let instance: Instance;

  const change = (id: number, body: Json) =>
    instance.send("PATCH", `/api/tokens/${String(id)}`, body);

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("changes and revokes nothing for a session that ended while the request was on its way", async () => {
    const token = await createAgentToken(instance, "budget agent", { dailyBudget: 3 });

    assert.equal(await changeBudget(instance.core, "ended", token.id, null), null);
    assert.equal(await revokeToken(instance.core, "ended", token.id), null);
    assert.equal((await budgetOf(instance, token.id)).kind, "within");
  });

  it("answers 404 for a token that does not exist, and 403 to an agent token", async () => {
    const token = await createAgentToken(instance, "budget agent", { dailyBudget: 3 });

    assert.equal((await change(987_654, { dailyBudget: 1 })).status, 404);

    const asToken = await instance.sendWithToken(
      token.value,
      "PATCH",
      `/api/tokens/${String(token.id)}`,
      { dailyBudget: null },
    );

    assert.equal(asToken.status, 403);
    assert.equal((await budgetOf(instance, token.id)).kind, "within");
  });
});
