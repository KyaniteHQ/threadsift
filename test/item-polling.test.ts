import assert from "node:assert/strict";

import { it, vi, onTestFinished } from "vitest";

import { useItemPolling } from "../web/src/store/item-polling.ts";
import { fetchStandIn } from "./fetch-stand-in.ts";
import { itemOf } from "./list-fixtures.ts";
import { drawn, giveWindow, openOn, reactPage } from "./react-page.ts";

const { createElement } = await import("react");

const START = 1_000_000;

const ignored = () => {};
const nothingWritten = () => () => false;

const page = reactPage();

it("asks for a processing Item each second at first, and every 5 seconds after 10 answers", async () => {
  const waits: Array<number> = [];
  const reads = vi.fn<() => void>();
  const signal = new AbortController().signal;
  const ticket = { take: () => signal, current: () => signal };
  let now = START;
  const timers: Array<() => void> = [];

  vi.spyOn(Date, "now").mockImplementation(() => now);
  fetchStandIn(() => {
    reads();

    return Promise.resolve(Response.json({ item: { ...itemOf(1, 1), status: "processing" } }));
  });

  function Probe() {
    useItemPolling("1", { onRead: ignored, onGone: ignored, ticket, since: nothingWritten });

    return null;
  }

  giveWindow("clearTimeout", () => {});
  giveWindow("setTimeout", (run: () => void, ms: number) => {
    waits.push(ms);
    timers.push(() => {
      now += ms;
      run();
    });

    return waits.length;
  });

  const { close } = await openOn(page, createElement(Probe));
  onTestFinished(close);

  while (reads.mock.calls.length < 12) {
    const asked = waits.length;

    timers.at(-1)?.();
    await vi.waitUntil(() => waits.length > asked);
  }

  await drawn();
  assert.deepEqual(waits, [...Array.from({ length: 10 }, () => 1000), 5000, 5000, 5000]);
});
