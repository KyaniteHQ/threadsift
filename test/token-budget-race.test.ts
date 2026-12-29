import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { createAgentToken } from "./agent-token.ts";
import { Instance } from "./instance.ts";
import { addLink, budgetOf } from "./token-budget-fixtures.ts";

describe("requests of one agent token at the same moment add no more Items than its daily budget", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("saves one of three concurrent Pastes of new links on a budget of 1 and answers 429 to the others", async () => {
    const token = await createAgentToken(instance, "budget agent", { dailyBudget: 1 });

    const answers = await Promise.all([1, 2, 3].map((number) => addLink(instance, token, number)));

    assert.deepEqual(
      answers.map(({ status }) => status).toSorted((first, second) => first - second),
      [201, 429, 429],
    );
    assert.equal((await budgetOf(instance, token.id)).added, 1);
  });
});
