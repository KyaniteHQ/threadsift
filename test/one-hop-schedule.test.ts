import assert from "node:assert/strict";

import { it, vi } from "vitest";
import { z } from "zod";

import { Instance, SECRET_KEY } from "./instance.ts";
import {
  LINKED,
  hopResults,
  seedGithubCooldown,
  DIGEST,
  toolsOf,
  warningsDuring,
  withoutComments,
} from "./one-hop-fixtures.ts";
import { redditAddressOf } from "./reader-thread-fixtures.ts";

const SavedSettingsSchema = z.object({ key: z.string() });

it("saving a Provider wakes the queued Digests for older Items with a candidate source and skips Items without one", async (t) => {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  t.onTestFinished(() => {
    vi.useRealTimers();
  });
  const instance = await Instance.start({ secretKey: SECRET_KEY });
  t.onTestFinished(() => instance.close());
  await instance.setUp();
  seedGithubCooldown(instance);
  const tools = toolsOf(instance);
  const linked = await tools.paste(
    redditAddressOf("older1"),
    withoutComments("older1", { url: LINKED }),
  );

  const bare = await tools.paste(redditAddressOf("older2"), withoutComments("older2", {}));

  const withCaller = await tools.paste(
    redditAddressOf("older3"),
    withoutComments("older3", { url: LINKED }),
    DIGEST,
  );

  await instance.settledItem(linked.item.id);
  await instance.settledItem(bare.item.id);
  await instance.settledItem(withCaller.item.id);

  const { warnings, value: saved } = await warningsDuring(async () => {
    const answer = await instance.send("PUT", "/api/settings/ai", {
      provider: "openai-compatible",
      baseUrl: "http://127.0.0.1:9/v1",
      model: "a-model",
      key: "a-key-for-a-provider-that-is-never-called",
    });

    await instance.settledItem(linked.item.id);
    await instance.settledItem(withCaller.item.id);

    return answer;
  });

  assert.equal(saved.status, 200);
  assert.equal(SavedSettingsSchema.parse(JSON.parse(saved.body)).key, "saved");
  assert.deepEqual(hopResults(warnings), ["waiting", "waiting"]);
  assert.equal((await instance.settledItem(linked.item.id)).status, "ready");
  assert.deepEqual(tools.digestJobs(linked.item.id), [{ state: "done", attempts: 0 }]);
  assert.deepEqual(tools.digestJobs(withCaller.item.id), [{ state: "done", attempts: 0 }]);
  assert.equal(tools.suppliedDigests(withCaller.item.id), 0);
  assert.deepEqual(tools.digestJobs(bare.item.id), []);
  assert.deepEqual(tools.aiTasks(linked.item.id), []);
});
