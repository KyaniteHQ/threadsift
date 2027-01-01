import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";

import { TokenListResponseSchema } from "../src/core/contract/access-wire.ts";
import { createAgentToken } from "./agent-token.ts";
import { Instance } from "./instance.ts";
import { firstResolved } from "./short-link-fixtures.ts";
import { addLink, budgetOf, xLink } from "./token-budget-fixtures.ts";

const SHORT = "https://t.co/known1";

describe("the agent tokens of an Instance", () => {
  let instance: Instance;

  beforeEach(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterEach(() => instance.close());

  const names = async () =>
    (await instance.read("GET", "/api/tokens", TokenListResponseSchema)).tokens.map(
      ({ name }) => name,
    );

  it("are all revoked when the confirmed ids are the stored ones, also with ids of one and two digits, and none otherwise", async () => {
    const { id: nine } = await createAgentToken(instance, "nine", { dailyBudget: null });
    const { id: ten } = await createAgentToken(instance, "ten", { dailyBudget: null });

    instance.database.exec("update agent_tokens set id = 9 where id = ?", nine);
    instance.database.exec("update agent_tokens set id = 10 where id = ?", ten);

    const revoked = async (ids: ReadonlyArray<number>) =>
      (await instance.send("DELETE", "/api/tokens", { ids: [...ids] })).status;

    assert.equal(await revoked([9]), 409);
    assert.deepEqual((await names()).length, 2);
    assert.equal(await revoked([10, 9]), 204);
    assert.deepEqual(await names(), []);
  });

  it("take a new budget one at a time", async () => {
    const changed = await createAgentToken(instance, "changed", { dailyBudget: 3 });
    const other = await createAgentToken(instance, "other", { dailyBudget: 3 });
    const path = `/api/tokens/${String(changed.id)}`;

    assert.equal((await instance.send("PATCH", path, { dailyBudget: 1 })).status, 200);
    assert.deepEqual(
      [await budgetOf(instance, changed.id), await budgetOf(instance, other.id)],
      [
        { kind: "within", limit: 1, added: 0 },
        { kind: "within", limit: 3, added: 0 },
      ],
    );
  });

  it("may still refresh a known Item after the owner lowered a budget below what they added", async () => {
    const token = await createAgentToken(instance, "budget agent", { dailyBudget: 3 });

    for (const number of [71, 72]) {
      assert.equal((await addLink(instance, token, number)).status, 201);
    }

    const path = `/api/tokens/${String(token.id)}`;

    assert.equal((await instance.send("PATCH", path, { dailyBudget: 1 })).status, 200);
    assert.equal((await addLink(instance, token, 71)).status, 200);
    assert.equal((await addLink(instance, token, 73)).status, 429);
  });

  it("use no budget for a short link that the library already resolved", async () => {
    await firstResolved(instance, SHORT, xLink(81));

    const token = await createAgentToken(instance, "budget agent", { dailyBudget: 1 });

    assert.equal((await addLink(instance, token, 82)).status, 201);
    assert.equal((await budgetOf(instance, token.id)).kind, "spent");

    const known = await instance.sendWithToken(token.value, "POST", "/api/v1/items", {
      url: SHORT,
    });

    assert.equal(known.status, 200, known.body);
  });
});
