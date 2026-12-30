import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it, vi } from "vitest";

import { pause } from "../src/core/contract/pause.ts";
import { networkResponseOf, wireResponseOf } from "../src/core/kernel/network.ts";
import { outcomesOf, storedItems } from "./batch-fixtures.ts";
import { Instance } from "./instance.ts";
import { withSteppedClock } from "./stepped-clock.ts";

const SLOW_MS = 40;
const SHORT = "https://t.co/";
const TARGET = "https://held.test/";

const short = (name: string): string => `${SHORT}${name}`;
const waitFor = (name: string): number => (name === "s0" ? 3 * SLOW_MS : SLOW_MS);
const names = (count: number): ReadonlyArray<string> =>
  Array.from({ length: count }, (_, at) => `s${String(at)}`);

const answerOf = (status: number, location: string | null) =>
  networkResponseOf(
    wireResponseOf(new Response(null, { status, headers: location === null ? {} : { location } })),
  );

describe("a batch with several short links", () => {
  let instance: Instance;
  let asked: Array<string>;
  let open: number;
  let most: number;

  const batch = async (urls: ReadonlyArray<string>) => {
    const last = storedItems(instance).at(-1)?.id;
    const answer = await instance.send("POST", "/api/v1/items/batch", {
      links: urls.map((url) => ({ url })),
    });

    assert.equal(answer.status, 200, answer.body);

    return {
      outcomes: outcomesOf(answer),
      saved: storedItems(instance, last).map(({ url }) => url),
    };
  };

  const savedOf = async (...urls: ReadonlyArray<string>) => (await batch(urls)).saved;

  beforeEach(async () => {
    instance = await Instance.start();
    await instance.setUp();
    asked = [];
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
      } finally {
        open -= 1;
      }

      return name.startsWith("dead") ? answerOf(404, null) : answerOf(302, `${TARGET}${name}`);
    });
  });

  afterEach(() => instance.close());

  it("resolves at most five at a time, and saves in the order sent", async () => {
    const sent = names(12);

    assert.deepEqual(await batch(sent.map((name) => short(name))), {
      outcomes: sent.map(() => "added"),
      saved: sent.map((name) => `${TARGET}${name}`),
    });
    assert.equal(most, 5);
    assert.deepEqual(asked.toSorted(), sent.toSorted());
  });

  it("gives a short link that leads through others 10 seconds in all, sent alone or beside another", async () => {
    const STEP_MS = 900;

    await withSteppedClock(async (step) => {
      vi.spyOn(instance.core.network, "get").mockImplementation(async (url, signal) => {
        if (!url.startsWith(SHORT)) return answerOf(200, null);

        const [name = "", left = "0"] = url.slice(SHORT.length).split("-");

        if (left === "0") return answerOf(302, `${TARGET}${name}`);

        await step(STEP_MS);
        signal.throwIfAborted();

        return answerOf(302, short(`${name}-${String(Number(left) - 1)}`));
      });

      assert.deepEqual(await savedOf(short("a-11")), [`${TARGET}a`]);
      assert.deepEqual(await savedOf(short("b-12")), []);
      assert.deepEqual(await savedOf(short("c-11"), short("d-0")), [`${TARGET}c`, `${TARGET}d`]);
      assert.deepEqual(await savedOf(short("e-12"), short("f-0")), [`${TARGET}f`]);
    });
  });

  it("asks once for a repeated link and never for one the library knows, and one dead link spoils no other", async () => {
    await batch([short("known")]);
    asked.length = 0;

    const answered = await batch([
      short("known"),
      short("a"),
      short("dead"),
      short("a?utm_source=again"),
      `${TARGET}plain`,
      short("b"),
    ]);

    assert.deepEqual(answered, {
      outcomes: ["known", "added", "refused", "known", "added", "added"],
      saved: [`${TARGET}a`, `${TARGET}plain`, `${TARGET}b`],
    });
    assert.deepEqual(asked.toSorted(), ["a", "b", "dead"]);
  });
});
