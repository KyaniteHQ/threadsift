import assert from "node:assert/strict";

import { describe, it } from "vitest";
import { z } from "zod";

import { VerifyResultSchema } from "../src/core/contract/ai-settings-contract.ts";
import { VERIFY_ANSWER, VERIFY_PATH } from "./grok-bot-provider-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { listening } from "./loopback-server.ts";

const TaskSchema = z.object({ state: z.string(), refusal: z.string().nullable() });

const reply = (content: string) =>
  Response.json({
    id: "reply",
    created: 0,
    model: "offline",
    choices: [{ index: 0, message: { role: "assistant", content }, finish_reason: "stop" }],
    usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
  });

async function verifiedWith(answer: () => Response) {
  let asked = 0;
  const instance = await Instance.start({ secretKey: SECRET_KEY });
  await using cleanup = new AsyncDisposableStack();

  cleanup.defer(() => instance.close());
  await instance.setUp();

  const model = await listening(() => {
    asked += 1;

    return answer();
  });

  cleanup.defer(model.stop);

  const saved = await instance.send("PUT", "/api/settings/ai", {
    provider: "openai-compatible",
    baseUrl: `${model.url}/v1`,
    model: "offline",
    key: "not-used",
  });

  assert.equal(saved.status, 200, saved.body);

  const verified = await instance.read("POST", VERIFY_PATH, VerifyResultSchema);

  return {
    asked,
    verified,
    tasks: instance.database.rows(TaskSchema, "select state, refusal from ai_tasks"),
  };
}

describe("Verify asks the saved model for one Digest", () => {
  it("shows the Digest and completes its task", async () => {
    const { asked, verified, tasks } = await verifiedWith(() =>
      reply(JSON.stringify(VERIFY_ANSWER)),
    );

    assert.equal(
      verified.kind === "done" ? verified.digest.title : verified.kind,
      VERIFY_ANSWER.title,
    );
    assert.equal(asked, 1);
    assert.deepEqual(tasks, [{ state: "done", refusal: null }]);
  });

  it("says why when the key is refused, and fails its task", async () => {
    const { verified, tasks } = await verifiedWith(() => Response.json({}, { status: 401 }));

    assert.equal(verified.kind === "refused" ? verified.reason : verified.kind, "wrong-key");
    assert.deepEqual(tasks, [{ state: "failed", refusal: "wrong-key" }]);
  });
});
