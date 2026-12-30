import assert from "node:assert/strict";

import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, it } from "vitest";

import { HOUR_MS, MINUTE_MS } from "../src/core/contract/time-units.ts";
import { agentTokens } from "../src/core/schema/schema.ts";
import { createAgentToken } from "./agent-token.ts";
import { Instance } from "./instance.ts";

describe("the last use of an agent token", () => {
  let instance: Instance;

  beforeEach(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterEach(() => instance.close());

  it("is written again only when the stored one is an hour old", async () => {
    const { db } = instance.core;
    const { id, value } = await createAgentToken(instance, "budget agent", { dailyBudget: null });
    const usedAfter = async (age: number) => {
      const before = Date.now() - age;

      await db.update(agentTokens).set({ lastUsedAt: before }).where(eq(agentTokens.id, id));
      assert.equal((await instance.sendWithToken(value, "GET", "/api/v1/items")).status, 200);

      const [token] = await db.select({ at: agentTokens.lastUsedAt }).from(agentTokens);

      return token?.at !== before;
    };

    assert.equal(await usedAfter(HOUR_MS - MINUTE_MS), false);
    assert.equal(await usedAfter(HOUR_MS), true);
  });
});
