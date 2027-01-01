import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { BudgetRefusalSchema } from "../src/core/contract/error-wire.ts";
import { parseLink } from "../src/core/contract/links.ts";
import { DAY_MS } from "../src/core/contract/time-units.ts";
import { createAgentToken } from "./agent-token.ts";
import { storedItems } from "./batch-fixtures.ts";
import { atClock } from "./clock-fixtures.ts";
import { Instance } from "./instance.ts";
import {
  addBatch,
  addLink,
  budgetOf,
  lowerBudgetOnAdd,
  nextMidnight,
  xLink,
} from "./token-budget-fixtures.ts";

const other = (number: number) => xLink(number).replace("https://x.com", "http://twitter.com");

describe("an agent token adds up to its daily budget of Items and no more", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("answers 429 with the budget-spent code when the budget is spent, saves nothing, and still answers a link the library holds", async () => {
    const now = Date.now();
    await atClock(
      () => now,
      async () => {
        const token = await createAgentToken(instance, "budget agent", { dailyBudget: 1 });

        assert.equal((await addLink(instance, token, 11)).status, 201);

        const itemsBefore = await instance.itemTotal();
        const over = await addLink(instance, token, 12);

        assert.equal(over.status, 429);
        assert.equal(BudgetRefusalSchema.parse(JSON.parse(over.body)).code, "budget-spent");
        assert.equal(await instance.itemTotal(), itemsBefore);

        const known = await addLink(instance, token, 11);

        assert.equal(known.status, 200);

        const state = await budgetOf(instance, token.id);
        const refused = await instance.fetch("/api/v1/items", {
          method: "POST",
          headers: { authorization: `Bearer ${token.value}`, "content-type": "application/json" },
          body: JSON.stringify({ url: xLink(12) }),
        });

        assert.deepEqual(state, { kind: "spent", limit: 1, added: 1 });
        assert.equal(
          refused.headers.get("retry-after"),
          String(Math.ceil((nextMidnight(now) - now) / 1000)),
        );
      },
    );
  });

  it("refuses a batch that would cross the budget whole: nothing is saved, nothing is counted and the import cursor stays", async () => {
    const token = await createAgentToken(instance, "budget agent", { dailyBudget: 3 });

    await addLink(instance, token, 31);
    await addLink(instance, token, 32);

    const itemsBefore = await instance.itemTotal();

    const refused = await instance.sendWithToken(token.value, "POST", "/api/v1/items/batch", {
      links: [31, 33, 34].map((number) => ({ url: xLink(number) })),
      import: { name: "whole", cursor: "1" },
    });

    assert.equal(refused.status, 429);
    assert.equal(BudgetRefusalSchema.parse(JSON.parse(refused.body)).code, "budget-spent");
    assert.match(refused.body, /Send fewer new links/u);
    assert.equal(await instance.itemTotal(), itemsBefore);
    assert.equal((await instance.send("GET", "/api/imports/whole")).status, 404);
    assert.equal((await budgetOf(instance, token.id)).kind, "within");

    assert.equal((await addBatch(instance, token, [31, 33])).status, 200);
    assert.equal((await budgetOf(instance, token.id)).kind, "spent");
  });

  it("keeps what a batch saved before its budget ran out on the way, and leaves the import cursor", async () => {
    const now = Date.now();
    await atClock(
      () => now,
      async () => {
        const token = await createAgentToken(instance, "budget agent", { dailyBudget: 3 });
        const last = storedItems(instance).at(-1)?.id;

        lowerBudgetOnAdd(instance, token, 1);

        const cut = await instance.sendWithToken(token.value, "POST", "/api/v1/items/batch", {
          links: [51, 52, 53].map((number) => ({ url: xLink(number) })),
          import: { name: "cut", cursor: "1" },
        });

        instance.database.exec("drop trigger budget_lowered");

        assert.equal(cut.status, 429, cut.body);
        assert.equal(BudgetRefusalSchema.parse(JSON.parse(cut.body)).code, "budget-spent");
        assert.deepEqual(
          storedItems(instance, last).map(({ url }) => url),
          [parseLink(xLink(51)).normalizedUrl],
        );
        assert.equal((await budgetOf(instance, token.id)).added, 1);
        assert.equal((await instance.send("GET", "/api/imports/cut")).status, 404);
      },
    );
  });

  const removeNewest = async () => {
    const id = storedItems(instance).at(-1)?.id;

    assert.equal((await instance.send("DELETE", `/api/v1/items/${String(id)}`)).status, 204);
  };

  it("gives no place back for an Item that is deleted, until the next day", async () => {
    const noon = Math.ceil(Date.now() / DAY_MS) * DAY_MS + DAY_MS / 2;
    const token = await createAgentToken(instance, "budget agent", { dailyBudget: 2 });
    const added = (number: number, now: number) =>
      atClock(
        () => now,
        async () => (await addLink(instance, token, number)).status,
      );

    assert.equal(await added(61, noon), 201);
    await removeNewest();
    assert.equal(await added(61, noon), 201);
    await removeNewest();
    assert.equal(await added(62, noon), 429);
    assert.deepEqual(
      await atClock(
        () => noon,
        () => budgetOf(instance, token.id),
      ),
      { kind: "spent", limit: 2, added: 2 },
    );
    assert.equal(await added(62, noon + DAY_MS), 201);
    await removeNewest();
    assert.equal(await added(63, noon), 201, "a late save of the day before counts for that day");
    assert.deepEqual(
      await atClock(
        () => noon + DAY_MS,
        () => budgetOf(instance, token.id),
      ),
      { kind: "within", limit: 2, added: 1 },
    );
  });

  it("starts from the Items of today on the day of the update", async () => {
    const now = Date.now();
    await atClock(
      () => now,
      async () => {
        const token = await createAgentToken(instance, "budget agent", { dailyBudget: 3 });

        await addBatch(instance, token, [65, 66]);
        instance.database.exec("update agent_tokens set added_day = null, added_count = 0");
        assert.equal((await budgetOf(instance, token.id)).added, 2);
        assert.equal((await addLink(instance, token, 67)).status, 201);
        await removeNewest();
        assert.equal((await budgetOf(instance, token.id)).added, 3);
      },
    );
  });

  it("counts each new link of a list once, and none that the library holds, also under another spelling", async () => {
    const now = Date.now();
    await atClock(
      () => now,
      async () => {
        const token = await createAgentToken(instance, "budget agent", { dailyBudget: 20 });
        const list = (urls: ReadonlyArray<string>) =>
          instance.sendWithToken(token.value, "POST", "/api/v1/items/batch", {
            links: urls.map((url) => ({ url })),
          });

        await addLink(instance, token, 71);
        assert.equal(
          (await list([xLink(72), xLink(72), other(72), other(71), xLink(71), xLink(73)])).status,
          200,
        );
        assert.equal((await budgetOf(instance, token.id)).added, 3);
        await list([other(72), xLink(73)]);
        await addLink(instance, token, 73);
        await instance.sendWithToken(token.value, "POST", "/api/v1/items", { url: other(73) });
        assert.equal((await budgetOf(instance, token.id)).added, 3);
        await Promise.all([addLink(instance, token, 74), list([xLink(74), xLink(75)])]);
        assert.equal((await budgetOf(instance, token.id)).added, 5);
      },
    );
  });

  it("gives the owner's session and a token with no budget no limit, and counts a token with no budget", async () => {
    const free = await createAgentToken(instance, "budget agent", { dailyBudget: null });

    const freed = await Promise.all(
      [41, 42, 43, 44].map((number) => addLink(instance, free, number)),
    );

    assert.deepEqual(
      freed.map(({ status }) => status),
      [201, 201, 201, 201],
    );

    assert.deepEqual(await budgetOf(instance, free.id), { kind: "unlimited", added: 4 });

    const limited = await createAgentToken(instance, "budget agent", { dailyBudget: 1 });

    const byOwner = await Promise.all(
      [45, 46, 47].map((number) => instance.send("POST", "/api/v1/items", { url: xLink(number) })),
    );

    assert.deepEqual(
      byOwner.map(({ status }) => status),
      [201, 201, 201],
    );

    assert.deepEqual(await budgetOf(instance, limited.id), {
      kind: "within",
      limit: 1,
      added: 0,
    });
  });
});
