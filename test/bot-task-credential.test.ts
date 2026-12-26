import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { z } from "zod";

import {
  UNREACHABLE_ADDRESS,
  answerOf,
  picksFor,
  relatedLibrary,
  saveBot,
} from "./bot-task-fixtures.ts";
import type { BotLibrary } from "./bot-task-fixtures.ts";
import { answered } from "./bot-task-http.ts";
import { sentRelatedTask, step, taskAfterStart } from "./bot-task-lifecycle.ts";
import { digestOfToken, taskRow } from "./bot-task-rows.ts";
import { KEY, PATH } from "./grok-bot-fixtures.ts";
import { storedBytes } from "./instance-database.ts";
import { Instance, SECRET_KEY } from "./instance.ts";

const SentSchema = z.object({ callbackToken: z.string() });

describe("the task credential is kept only as a digest and ends at a resend", () => {
  let instance: Instance;
  let library: BotLibrary;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    await saveBot(instance);
    library = await relatedLibrary(instance);
  });

  afterAll(() => instance.close());

  it("stores a digest, holds the value in no database file, and replaces the digest at a resend so the first credential answers 401", async () => {
    const logged = vi.spyOn(console, "warn");
    const posted = vi.spyOn(instance.core.network, "post");
    const { job, id, token } = await taskAfterStart(instance, library.source);
    const issued = taskRow(instance, id);

    assert.equal(issued.callback_hash, digestOfToken(token));
    assert.notEqual(issued.callback_hash, token);
    assert.ok(token.startsWith("tst_"));

    await assert.rejects(step(instance, job), /send failed: unreachable/u);

    const renewed = taskRow(instance, id);

    const stale = await answered(
      instance,
      { id, token },
      answerOf(picksFor(library.candidates[0])),
    );

    const files = storedBytes(instance.databaseFile);
    const lines = logged.mock.calls.map((args) => String(args[0]));
    const [, body = "", , headers] = posted.mock.calls[0] ?? [];
    const resent = SentSchema.parse(JSON.parse(body)).callbackToken;

    assert.equal(headers?.["x-automation-key"], KEY);
    assert.ok(lines.every((line) => !line.includes(resent)));
    assert.equal(renewed.callback_hash, digestOfToken(resent));
    assert.ok(!files.includes(resent));

    assert.ok(renewed.callback_hash !== null && renewed.callback_hash.length > 0);
    assert.ok(files.includes(renewed.callback_hash));

    assert.notEqual(renewed.callback_hash, issued.callback_hash);
    assert.deepEqual([renewed.state, renewed.refusal], ["failed", "unreachable"]);
    assert.equal(stale.status, 401);
    assert.ok(!files.includes(token));
    assert.ok(lines.some((line) => line.includes("grok-bot-send")));
    assert.ok(lines.every((line) => !line.includes(token) && !line.includes("no-such-host")));
  });

  it("closes the running tasks when the owner replaces only the key, not when the same key is saved again", async () => {
    const task = await sentRelatedTask(instance, library.source);

    await saveBot(instance);
    assert.equal(taskRow(instance, task.id).state, "running");

    const saved = await instance.send("PUT", PATH, {
      webhookUrl: UNREACHABLE_ADDRESS,
      key: "another-key-for-the-same-address",
    });

    assert.equal(saved.status, 200, saved.body);
    assert.equal(taskRow(instance, task.id).state, "failed");
  });
});
