import assert from "node:assert/strict";

import { it } from "vitest";

import { changeBudget, revokeToken } from "../src/features/access/core/tokens.ts";
import { createAgentToken } from "./agent-token.ts";
import { container } from "./reading-fixtures.ts";
import { budgetOf } from "./token-budget-fixtures.ts";

it("changes and revokes no agent token for a session that ended while the request was on its way", async (t) => {
  const { instance } = await container(t);
  const token = await createAgentToken(instance, "budget agent", { dailyBudget: 3 });

  assert.equal(await changeBudget(instance.core, "ended", token.id, null), null);
  assert.equal(await revokeToken(instance.core, "ended", token.id), null);
  assert.equal((await budgetOf(instance, token.id)).kind, "within");
});
