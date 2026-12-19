import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";

import { answersSession } from "../tools/x-api-probe-app.ts";
import { silent } from "./loopback-server.ts";

const DEADLINE_MS = 200;
const PATIENCE_MS = 5000;

describe("the start check of the X API probe's app gives up on a call at its deadline", () => {
  it("reports no answer when the app accepts the connection and never answers", async () => {
    const server = await silent();

    try {
      const outcome = await Promise.race([
        answersSession(server.url, DEADLINE_MS),
        sleep(PATIENCE_MS, "still waiting", { ref: false }),
      ]);

      assert.equal(outcome, false);
    } finally {
      await server.stop();
    }
  });
});
