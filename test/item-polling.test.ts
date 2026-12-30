import assert from "node:assert/strict";

import { describe, it, onTestFinished, vi } from "vitest";

import { ItemSchema } from "../src/core/contract/item-wire.ts";
import { useItemPolling } from "../web/src/store/item-polling.ts";
import { fetchStandIn } from "./fetch-stand-in.ts";
import { drawnHook } from "./hook-page.ts";
import { itemOf } from "./list-fixtures.ts";
import { drawn, reactPage } from "./react-page.ts";

const processing = (id: number) => ItemSchema.parse({ ...itemOf(id, id), status: "processing" });

describe("an Item that is still being processed", () => {
  const page = reactPage();

  async function listed(count: number, answered: Promise<void> | null) {
    const asked: Array<number> = [];
    const items = Array.from({ length: count }, (_, at) => processing(at + 1));

    vi.useFakeTimers({
      toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval", "Date"],
    });
    onTestFinished(() => {
      vi.useRealTimers();
    });
    fetchStandIn(async (path) => {
      asked.push(Date.now());
      await answered;

      return Response.json({ item: processing(Number(path.split("/").at(-2))) });
    });

    const { close } = await drawnHook(page, () => {
      useItemPolling(items);
    });
    onTestFinished(close);
    await drawn();

    return {
      asked,
      passes: async (seconds: number) => {
        for (let second = 0; second < seconds; second += 1) {
          await vi.advanceTimersByTimeAsync(1000);
          await drawn();
        }
      },
    };
  }

  it("is asked for each second at first, and every 5 seconds after 10 answers", async () => {
    const { asked, passes } = await listed(1, null);

    await passes(21);
    assert.deepEqual(
      asked.slice(1).map((at, index) => Math.round((at - (asked[index] ?? 0)) / 1000)),
      [...Array.from({ length: 9 }, () => 1), 5, 5],
    );
  });

  it("waits while 4 others are asked for", async () => {
    const held = Promise.withResolvers<void>();
    const { asked, passes } = await listed(6, held.promise);

    await passes(3);
    assert.equal(asked.length, 4);
    held.resolve();
    await passes(1);
    assert.ok(asked.length >= 6);
  });

  it("asks for no other one that waited once the tab is hidden", async () => {
    const held = Promise.withResolvers<void>();
    const { asked, passes } = await listed(6, held.promise);

    await passes(3);
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    onTestFinished(() => {
      Reflect.deleteProperty(document, "hidden");
    });
    held.resolve();
    await passes(1);
    assert.equal(asked.length, 4);
  });
});
