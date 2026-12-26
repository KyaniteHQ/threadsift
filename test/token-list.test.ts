import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";

import { TokenListResponseSchema } from "../src/core/contract/access-wire.ts";
import { Instance } from "./instance.ts";
import { firstResolved } from "./short-link-fixtures.ts";
import { addLink, budgetOf, makeToken, xLink } from "./token-budget-fixtures.ts";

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

  it("are listed newest first, and the later id first when two are equally old", async () => {
    await makeToken(instance, null, "first");
    await makeToken(instance, null, "second");
    await makeToken(instance, null, "oldest");
    instance.database.exec("update agent_tokens set created_at = 2");
    instance.database.exec("update agent_tokens set created_at = 1 where name = 'oldest'");

    assert.deepEqual(await names(), ["second", "first", "oldest"]);
  });

  it("are all revoked when the confirmed ids are the stored ones, also with ids of one and two digits, and none otherwise", async () => {
    const { id: nine } = await makeToken(instance, null, "nine");
    const { id: ten } = await makeToken(instance, null, "ten");

    instance.database.exec("update agent_tokens set id = 9 where id = ?", nine);
    instance.database.exec("update agent_tokens set id = 10 where id = ?", ten);

    const revoked = async (ids: ReadonlyArray<number>) =>
      (await instance.send("DELETE", "/api/tokens", { ids: [...ids] })).status;

    assert.equal(await revoked([9]), 409);
    assert.deepEqual((await names()).length, 2);
    assert.equal(await revoked([10, 9]), 204);
    assert.deepEqual(await names(), []);
  });

  it("may still refresh a known Item after the owner lowered a budget below what they added", async () => {
    const token = await makeToken(instance, 3);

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

    const token = await makeToken(instance, 1);

    assert.equal((await addLink(instance, token, 82)).status, 201);
    assert.equal((await budgetOf(instance, token.id)).kind, "spent");

    const known = await instance.sendWithToken(token.value, "POST", "/api/items", { url: SHORT });

    assert.equal(known.status, 200, known.body);
  });
});
