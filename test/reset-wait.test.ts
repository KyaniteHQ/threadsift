import assert from "node:assert/strict";
import { setImmediate } from "node:timers/promises";

import { afterEach, it, vi } from "vitest";

import { activateWhenSaved, resetWhenSaved } from "../web/src/data/reset-retry.ts";
import { fetchStandIn } from "./fetch-stand-in.ts";

const PATIENCE_MS = 30_000;
const STEP_MS = 500;

afterEach(() => {
  vi.useRealTimers();
});

const patience = () => ({
  signal: new AbortController().signal,
  patient: true,
  waiting: vi.fn<() => void>(),
});

it.each([
  {
    what: "a reset code",
    code: "wrong-reset-code",
    send: () => resetWhenSaved({ code: "saved later", revokeTokens: false, ...patience() }),
  },
  {
    what: "an owner key",
    code: "owner-key-changed",
    send: () => activateWhenSaved({ key: "saved later", ...patience() }),
  },
])(
  "asks for $what for 30 seconds, and then says that it did not arrive",
  async ({ code, send }) => {
    vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
    fetchStandIn(() =>
      Promise.resolve(Response.json({ error: "Not yet.", code }, { status: 403 })),
    );

    const started = Date.now();
    let waited: number | null = null;
    const outcome = send().finally(() => {
      waited = Date.now() - started;
    });

    for (let step = 0; step < (2 * PATIENCE_MS) / STEP_MS; step += 1) {
      if (waited !== null) break;

      await setImmediate();
      await vi.advanceTimersByTimeAsync(STEP_MS);
    }

    assert.ok(
      waited !== null && waited > PATIENCE_MS - 3000 && waited <= PATIENCE_MS,
      String(waited),
    );
    assert.deepEqual(await outcome, { kind: code });
  },
);

it.each([
  {
    what: "a reset keeps the answer that the code did not arrive",
    code: "wrong-reset-code",
    send: () => resetWhenSaved({ code: "saved later", revokeTokens: false, ...patience() }),
    kind: "wrong-reset-code",
  },
  {
    what: "an activation does not claim that nothing changed",
    code: "owner-key-changed",
    send: () => activateWhenSaved({ key: "saved later", ...patience() }),
    kind: "failed",
  },
])("when the time ends before the last answer, $what", async ({ code, send, kind }) => {
  vi.useFakeTimers({ toFake: ["Date", "setTimeout", "clearTimeout"] });
  let asked = 0;

  fetchStandIn((_input, init) => {
    asked += 1;

    if (asked === 1) {
      vi.setSystemTime(Date.now() + PATIENCE_MS - 1510);

      return Promise.resolve(Response.json({ error: "Not yet.", code }, { status: 403 }));
    }

    return new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        reject(new DOMException("Timed out.", "TimeoutError"));
      });
    });
  });

  const outcome = send();

  for (let turn = 0; turn < 10 && vi.getTimerCount() === 0; turn += 1) await setImmediate();

  await vi.advanceTimersByTimeAsync(1500);
  assert.equal(asked, 2);
  assert.deepEqual(await outcome, { kind });
});
