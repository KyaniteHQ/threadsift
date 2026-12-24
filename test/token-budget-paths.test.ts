import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { BudgetRefusalSchema } from "../src/core/contract/error-wire.ts";
import { Instance } from "./instance.ts";
import { connectBoth } from "./mcp-client.ts";
import type { Agents } from "./mcp-client.ts";
import { addBatch, addLink, makeToken } from "./token-budget-fixtures.ts";
import { authored } from "./x-thread-fixtures.ts";

const PAGE = {
  markdown: "A page of text that an agent read in its own tab.\n\n".repeat(20),
  title: "A page",
};

describe("every way a token adds an Item draws on the same daily budget", () => {
  let instance: Instance;
  let agents: Agents;
  let mcpToken: Awaited<ReturnType<typeof makeToken>>;

  const withPage = (token: Awaited<ReturnType<typeof makeToken>>, address: string) =>
    instance.sendWithToken(token.value, "POST", "/api/items", { url: address, page: PAGE });

  const withContent = (token: Awaited<ReturnType<typeof makeToken>>, postId: string) =>
    instance.sendWithToken(token.value, "POST", "/api/items", {
      url: `https://x.com/someone/status/${postId}`,
      content: [JSON.stringify(authored(postId))],
    });

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
    mcpToken = await makeToken(instance, 2, "mcp budget");
    agents = await connectBoth(instance, mcpToken);
  });

  afterAll(async () => {
    await agents.legacy.close();
    await agents.modern.close();
    await instance.close();
  });

  it("refuses a link, a page, a thread and a batch of new links with 429 once the budget is spent, and saves none", async () => {
    const token = await makeToken(instance, 1);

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
