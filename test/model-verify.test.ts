import assert from "node:assert/strict";

import { describe, it } from "vitest";
import { z } from "zod";

import { VerifyResultSchema } from "../src/core/contract/ai-settings-contract.ts";
import { fakeAnswer, fakeFailure } from "../tools/sample-instance/fake-claude.ts";
import { VERIFY_ANSWER, VERIFY_PATH } from "./grok-bot-provider-fixtures.ts";
import { Instance } from "./instance.ts";
import { saveProvider } from "./library-fixtures.ts";
import { listening } from "./loopback-server.ts";

const TaskSchema = z.object({ state: z.string(), refusal: z.string().nullable() });

async function verifiedWith(answer: object) {
  let asked = 0;
  await using cleanup = new AsyncDisposableStack();
  const model = await listening(() => {
    asked += 1;

    return Response.json(answer);
  });

  cleanup.defer(model.stop);

  const instance = await Instance.start({ model: model.url });

  cleanup.defer(() => instance.close());
  await instance.setUp();
  await saveProvider(instance);

  const verified = await instance.read("POST", VERIFY_PATH, VerifyResultSchema);

  return {
    asked,
    verified,
    tasks: instance.database.rows(TaskSchema, "select state, refusal from ai_tasks"),
  };
}

describe("Verify asks the saved model for one Digest", () => {
  it("shows the Digest and completes its task", async () => {
    const { asked, verified, tasks } = await verifiedWith(fakeAnswer(VERIFY_ANSWER));

    assert.equal(
      verified.kind === "done" ? verified.digest.title : verified.kind,
      VERIFY_ANSWER.title,
    );
    assert.equal(asked, 1);
    assert.deepEqual(tasks, [{ state: "done", refusal: null }]);
  });

  it("says why when the login is refused, and fails its task", async () => {
    const { verified, tasks } = await verifiedWith(fakeFailure(401));

    assert.equal(verified.kind === "refused" ? verified.reason : verified.kind, "wrong-key");
    assert.deepEqual(tasks, [{ state: "failed", refusal: "wrong-key" }]);
  });
});
