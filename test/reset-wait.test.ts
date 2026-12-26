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
