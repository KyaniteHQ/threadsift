import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { BatchBudgetRefusalSchema, BatchResponseSchema } from "../src/core/contract/batch-wire.ts";
import { pause } from "../src/core/contract/pause.ts";
import type { NetworkResponse } from "../src/core/kernel/network.ts";
import { Instance } from "./instance.ts";
import { withSteppedClock } from "./stepped-clock.ts";
import { makeToken } from "./token-budget-fixtures.ts";

const SLOW_MS = 40;
const HELD_MS = 60_000;
const SLOW_ANSWER_MS = 300;
const SHORT = "https://t.co/";
const TARGET = "https://held.test/";
const NO_LIMIT = { retryAfter: null, remaining: null, reset: null };

const short = (name: string): string => `${SHORT}${name}`;
const waitFor = (name: string): number => {
  if (name.startsWith("held")) return HELD_MS;

  if (name.startsWith("slow")) return SLOW_ANSWER_MS;

  return name === "s0" ? 3 * SLOW_MS : SLOW_MS;
};
const names = (count: number): ReadonlyArray<string> =>
  Array.from({ length: count }, (_, at) => `s${String(at)}`);

async function* noBody(): AsyncGenerator<Uint8Array> {}

function answerOf(status: number, location: string | null): NetworkResponse {
  return { status, location, contentType: null, rateLimit: NO_LIMIT, body: noBody() };
}

describe("a batch with several short links", () => {
  let instance: Instance;
  let asked: Array<string>;
  let stopped: Array<string>;
  let open: number;
  let most: number;

  const batch = async (urls: ReadonlyArray<string>) => {
    const answer = await instance.send("POST", "/api/items/batch", {
      links: urls.map((url) => ({ url })),
    });

    assert.equal(answer.status, 200, answer.body);

    return BatchResponseSchema.parse(JSON.parse(answer.body)).results;
  };

  const savedAt = async (urls: ReadonlyArray<string>) =>
    (await batch(urls)).map((result) => "item" in result && result.item.normalizedUrl);

  beforeEach(async () => {
    instance = await Instance.start();
    await instance.setUp();
    asked = [];
    stopped = [];
    open = 0;
    most = 0;
    vi.spyOn(instance.core.network, "get").mockImplementation(async (url, signal) => {
      if (!url.startsWith(SHORT)) return answerOf(200, null);

      const name = url.slice(SHORT.length);

      asked.push(name);
      open += 1;
      most = Math.max(most, open);

      try {
        await pause(waitFor(name), signal);
        signal.throwIfAborted();
      } catch (error) {
        stopped.push(name);

        throw error;
      } finally {
        open -= 1;
      }

      return name.startsWith("dead") ? answerOf(404, null) : answerOf(302, `${TARGET}${name}`);
    });
  });

  afterEach(() => instance.close());

  it("resolves at most five at a time, and saves in the order sent", async () => {
    const sent = names(12);
    const results = await batch(sent.map((name) => short(name)));

    assert.deepEqual(
      results.map((result) => "item" in result && [result.outcome, result.item.normalizedUrl]),
      sent.map((name) => ["added", `${TARGET}${name}`]),
    );

    const ids = results.flatMap((result) => ("item" in result ? [result.item.id] : []));

    assert.deepEqual(
      ids,
      ids.toSorted((a, b) => a - b),
    );
    assert.equal(most, 5);
    assert.deepEqual(asked.toSorted(), sent.toSorted());
  });

  it("waits for a short link that answers late, sent alone or beside another", async () => {
    const alone = await batch([short("slow")]);
    const beside = await batch([short("slow?again=1"), short("a")]);

    assert.deepEqual(
      [...alone, ...beside].map((result) => "item" in result && result.item.normalizedUrl),
      [`${TARGET}slow`, `${TARGET}slow?again=1`, `${TARGET}a`],
    );
  });

  it("gives a short link that leads through others 2 minutes in all, sent alone or beside another", async () => {
    const STEP_MS = 7000;

    await withSteppedClock(async (step) => {
      vi.spyOn(instance.core.network, "get").mockImplementation(async (url, signal) => {
        if (!url.startsWith(SHORT)) return answerOf(200, null);

        const [name = "", left = "0"] = url.slice(SHORT.length).split("-");

        if (left === "0") return answerOf(302, `${TARGET}${name}`);

        await step(STEP_MS);
        signal.throwIfAborted();

        return answerOf(302, short(`${name}-${String(Number(left) - 1)}`));
      });

      assert.deepEqual(await savedAt([short("a-17")]), [`${TARGET}a`]);
      assert.deepEqual(await savedAt([short("b-18")]), [short("b-18")]);
      assert.deepEqual(await savedAt([short("c-17"), short("d-0")]), [`${TARGET}c`, `${TARGET}d`]);
      assert.deepEqual(await savedAt([short("e-18"), short("f-0")]), [short("e-18"), `${TARGET}f`]);
    });
  });

  it("asks once for a repeated link and never for one the library knows, and one dead link spoils no other", async () => {
    await batch([short("known")]);
    asked.length = 0;

    const results = await batch([
      short("known"),
      short("a"),
      short("dead"),
      short("a?utm_source=again"),
      `${TARGET}plain`,
      short("b"),
    ]);

    assert.deepEqual(
      results.map((result) => "item" in result && [result.outcome, result.item.normalizedUrl]),
      [
        ["known", `${TARGET}known`],
        ["added", `${TARGET}a`],
        ["added", short("dead")],
        ["known", `${TARGET}a`],
        ["added", `${TARGET}plain`],
        ["added", `${TARGET}b`],
      ],
    );
    assert.deepEqual(asked.toSorted(), ["a", "b", "dead"]);
  });

  it("stops asking when the budget of a token runs out on the way", async () => {
    const token = await makeToken(instance, 20);

    instance.database.exec(
      `create trigger budget_lowered after insert on items when new.added_by_token = ${String(token.id)}
       begin update agent_tokens set daily_budget = 1 where id = new.added_by_token; end`,
    );

    const cut = await instance.sendWithToken(token.value, "POST", "/api/items/batch", {
      links: [
        { url: short("first") },
        { url: `${TARGET}over` },
        ...names(12).map((name) => ({ url: short(`held-${name}`) })),
      ],
    });

    assert.equal(cut.status, 429, cut.body);
    assert.equal(BatchBudgetRefusalSchema.parse(JSON.parse(cut.body)).results?.length, 1);
    await vi.waitFor(() => {
      assert.equal(open, 0);
    });
    assert.ok(stopped.length >= 4);
    assert.deepEqual(asked.toSorted(), ["first", ...stopped].toSorted());
    assert.ok(asked.length <= 6, `asked for ${String(asked.length)}`);
  });
});
