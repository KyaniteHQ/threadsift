import assert from "node:assert/strict";

import { afterEach, beforeEach, describe, it } from "vitest";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { sweepDigests } from "../src/core/digest-state/digest-sweep.ts";
import { fakeAnswer } from "../tools/sample-instance/fake-claude.ts";
import { openJobOfKind } from "./bot-task-fixtures.ts";
import { fakeModel } from "./fake-model.ts";
import { generationOf } from "./grok-bot-provider-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { jobLoopIdle, saveProvider } from "./library-fixtures.ts";
import type { Listening } from "./loopback-server.ts";
import { oldRedditThread } from "./old-reddit-fixtures.ts";
import { pastedThread } from "./reader-thread-fixtures.ts";
import { DIGEST } from "./x-thread-client.ts";

const WORDS = { text: "The quokka post of an older version.", reply: "A quokka reply." };

const POST = "1000000000000001000";

describe("the Reddit text that an older version saved goes to no AI", () => {
  let instance: Instance;
  let model: Listening;
  let sent: Array<string>;

  beforeEach(async () => {
    sent = [];
    model = await fakeModel((prompt) => {
      sent.push(prompt);

      return fakeAnswer({ ...DIGEST, keptComments: [] });
    });
    instance = await Instance.start({ secretKey: SECRET_KEY, fakeAiAddress: model.url });
    await instance.setUp();
  });

  afterEach(async () => {
    await instance.close();
    await model.stop();
  });

  const digestJobs = (id: number) =>
    instance.database.rowCount("jobs", "kind = 'digest' and item_id = ?", id);

  it("when a Provider is saved, a Digest is asked for, or a job for it was still queued", async () => {
    const id = oldRedditThread(instance, "older1", WORDS);
    const digested = oldRedditThread(instance, "older2", WORDS);

    instance.database.exec(
      "insert into digests (item_id, title, summary, key_points, generation, created_at) values (?, 'Kept', 'The kept Summary.', '[\"One\"]', 0, 1)",
      digested,
    );
    await saveProvider(instance);
    await instance.send("POST", `/api/items/${String(id)}/digest`, {});
    await jobLoopIdle(instance);
    assert.equal(digestJobs(id), 0);

    const job = await openJobOfKind(instance, {
      kind: "digest",
      itemId: id,
      attemptGeneration: generationOf(instance, id),
    });

    await executeClaimed(instance.core, job);
    await pastedThread(instance, POST);
    await jobLoopIdle(instance);

    assert.equal(instance.database.rowCount("jobs", "id = ? and state = 'done'", job.id), 1);
    assert.deepEqual(
      sent.map((input) => input.includes("quokka")),
      [false],
    );
    assert.equal((await instance.detail(digested)).digest?.summary, "The kept Summary.");
    assert.equal((await instance.detail(id)).postText, WORDS.text);
  });

  it("when the sweep opens Digests for Grok Bot", async () => {
    const id = oldRedditThread(instance, "older3", WORDS);

    instance.database.exec("insert into settings (id, provider) values (1, 'grok-bot')");
    await sweepDigests(instance.core.db, Date.now());

    assert.equal(digestJobs(id), 0);
  });
});
