import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { call } from "../tools/upgrade-rehearsal-runtime.ts";
import { silent } from "./loopback-server.ts";

const DEADLINE_MS = 200;
const PATIENCE_MS = 5000;

describe("a call to the runtime of the upgrade rehearsal ends at its deadline", () => {
  it("rejects with a timeout when the runtime accepts the connection and never answers", async () => {
    const server = await silent();

    try {
      const runtime = {
        port: Number(new URL(server.url).port),
        ended: () => null,
        output: () => "",
        stop: () => Promise.resolve(),
      };
      const outcome = await Promise.race([
        assert
          .rejects(call(runtime, "/api/session", { deadlineMs: DEADLINE_MS }), {
            name: "TimeoutError",
          })
          .then(() => "timed out"),
        sleep(PATIENCE_MS, "still waiting", { ref: false }),
      ]);

      assert.equal(outcome, "timed out");
    } finally {
      await server.stop();
    }
  });
});
