import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { BudgetRefusalSchema } from "../src/core/contract/error-wire.ts";
import { createAgentToken } from "./agent-token.ts";
import type { AgentToken } from "./agent-token.ts";
import { Instance } from "./instance.ts";
import { addBatch, addLink } from "./token-budget-fixtures.ts";
import { authored } from "./x-thread-fixtures.ts";

const PAGE = {
  markdown: "A page of text that an agent read in its own tab.\n\n".repeat(20),
  title: "A page",
};

describe("every way a token adds an Item draws on the same daily budget", () => {
  let instance: Instance;

  const withPage = (token: AgentToken, address: string) =>
    instance.sendWithToken(token.value, "POST", "/api/v1/items", { url: address, page: PAGE });

  const withContent = (token: AgentToken, postId: string) =>
    instance.sendWithToken(token.value, "POST", "/api/v1/items", {
      url: `https://x.com/someone/status/${postId}`,
      content: JSON.stringify(authored(postId)),
    });

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("refuses a link, a page, a thread and a batch of new links with 429 once the budget is spent, and saves none", async () => {
    const token = await createAgentToken(instance, "budget agent", { dailyBudget: 1 });

    await addLink(instance, token, 11);

    const itemsBefore = await instance.itemTotal();

    const answers = await Promise.all([
      addLink(instance, token, 12),
      withPage(token, "https://example.com/budget-page-two"),
      withContent(token, "1000000000000000099"),
      addBatch(instance, token, [13, 14]),
    ]);

    assert.deepEqual(
      answers.map(({ status }) => status),
      [429, 429, 429, 429],
    );

    assert.ok(
      answers.every(
        ({ body }) => BudgetRefusalSchema.parse(JSON.parse(body)).code === "budget-spent",
      ),
    );

    assert.equal(await instance.itemTotal(), itemsBefore);
  });
});
