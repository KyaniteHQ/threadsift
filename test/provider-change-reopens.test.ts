import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { z } from "zod";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { HOUR_MS, MINUTE_MS } from "../src/core/contract/time-units.ts";
import { networkResponseOf, wireResponseOf } from "../src/core/kernel/network.ts";
import { newCallbackCredential } from "../src/features/ai/core/callback-credential.ts";
import { DIGEST_INSTRUCTIONS } from "../src/features/digest/core/digest-prompt.ts";
import { fakeAnswer, fakeFailure } from "../tools/sample-instance/fake-claude.ts";
import { openJobOfKind, saveBot, selectGrokBot } from "./bot-task-fixtures.ts";
import { PATH } from "./grok-bot-fixtures.ts";
import { generationOf } from "./grok-bot-provider-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { saveProvider, until } from "./library-fixtures.ts";
import { listening } from "./loopback-server.ts";
import type { Listening } from "./loopback-server.ts";
import { pastedThread } from "./reader-thread-fixtures.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { DIGEST } from "./x-thread-client.ts";
import { fullXItem } from "./x-withdraw-item.ts";

const ANSWER = { ...DIGEST, keptComments: [] };

const POST = "1000000000000001000";

const PAUSED_MS = 10_000;

const working = (prompt: string) =>
  prompt.startsWith(DIGEST_INSTRUCTIONS) ? fakeAnswer(ANSWER) : fakeFailure(503);

let instance: Instance;
let model: Listening;
let answer: (prompt: string) => object | Promise<object>;

beforeEach(async () => {
  answer = working;
  model = await listening(async (request: Request) =>
    Response.json(await answer(await request.text())),
  );
  instance = await Instance.start({ secretKey: SECRET_KEY, model: model.url });
  await instance.setUp();
});

afterEach(async () => {
  vi.restoreAllMocks();
  await instance.close();
  await model.stop();
});

const openDigests = (itemId: number) =>
  instance.database.rowCount("jobs", "kind = 'digest' and state <> 'done' and item_id = ?", itemId);

const digested = (itemId: number) =>
  until(
    "the Digest of the new Provider",
    () =>
      instance.database.rowCount(
        "digests",
        "item_id = ? and generation = (select generation from items where id = item_id)",
        itemId,
      ),
    (count) => count === 1,
  );

const marker = (itemId: number) =>
  instance.database.rows(
    z.object({ digest_marker: z.string().nullable() }),
    "select digest_marker from items where id = ?",
    itemId,
  )[0]?.digest_marker;

it("asks the new Provider when the refusal of the old login arrives after the save", async () => {
  answer = async () => {
    answer = working;
    await saveProvider(instance);

    return fakeFailure(401);
  };
  await saveProvider(instance);
  const itemId = await pastedThread(instance, POST);

  await digested(itemId);

  expect(marker(itemId)).toBeNull();
});

it("does not wait out the pause of the old Provider after another is saved", async () => {
  answer = () => fakeFailure(429);
  await saveProvider(instance);
  const itemId = await pastedThread(instance, POST);
  await until(
    "the pause of the old Provider",
    () =>
      instance.database.rowCount(
        "jobs",
        "kind = 'digest' and state = 'queued' and next_attempt_at > ?",
        Date.now() + PAUSED_MS,
      ),
    (count) => count === 1,
  );

  answer = working;
  await saveProvider(instance);

  await digested(itemId);
});

it("makes the Digest of a text that changed while no Provider was saved", async () => {
  const itemId = await pastedThread(instance, POST, { digest: DIGEST });
  await instance.settledItem(itemId);
  await pastedThread(instance, POST, { text: "Another text altogether." });
  await instance.settledItem(itemId);
  expect(marker(itemId)).toBe("provider-unset");

  await saveProvider(instance);

  await digested(itemId);
  expect(marker(itemId)).toBeNull();
});

it("opens the refused Digests again when a new Grok Bot key is saved", async () => {
  const itemId = await pastedThread(instance, POST, { digest: DIGEST });
  await instance.settledItem(itemId);
  await saveBot(instance);
  await selectGrokBot(instance);
  instance.database.exec("delete from digests");
  vi.spyOn(instance.core.network, "post").mockImplementation(() =>
    Promise.resolve(networkResponseOf(wireResponseOf(new Response("{}", { status: 401 })))),
  );
  const job = await openJobOfKind(instance, {
    kind: "digest",
    itemId,
    attempts: 2,
    attemptGeneration: generationOf(instance, itemId),
  });
  await executeClaimed(instance.core, job);
  expect([marker(itemId), openDigests(itemId)]).toEqual(["key-refused", 0]);

  const saved = await instance.send("PUT", PATH, {
    webhookUrl: "https://no-such-host.invalid/automations/webhook/none",
    key: "another-key",
  });

  expect([saved.status, openDigests(itemId)]).toEqual([200, 1]);
});

it("ends the task of the Grok Bot when X removes a reply that was sent to it", async () => {
  const { itemId, plain } = await fullXItem(instance, 1_000_000_000_000_010_000n);
  const { exec, rows } = instance.database;
  await saveBot(instance);
  await selectGrokBot(instance);
  exec("update jobs set state = 'done', claim_expires = null");
  const later = Date.now() + HOUR_MS;
  const { hash } = newCallbackCredential(instance.core.crypto);
  exec(
    "insert into jobs (kind, item_id, state, wait_reason, next_attempt_at, attempts, attempt_generation, stale_requeues) select 'digest', id, 'queued', 'grok-bot', ?, 0, generation, 0 from items where id = ?",
    later,
    itemId,
  );
  exec(
    "insert into ai_tasks (kind, item_id, job_id, inputs, input_revision, executor, deadline, state, sent_at, callback_hash, purpose) select 'digest', item_id, id, ?, attempt_generation, 'grok-bot', ?, 'running', 1, ?, 'work' from jobs where kind = 'digest' and state = 'queued'",
    JSON.stringify({ comments: [{ id: plain, body: "x" }] }),
    later,
    hash,
  );

  await appliedUnderLease(instance, [{ action: "delete", id: plain }], Date.now());

  const [task] = rows(
    z.object({ state: z.string(), next_attempt_at: z.number() }),
    "select t.state, j.next_attempt_at from ai_tasks t join jobs j on j.id = t.job_id where t.callback_hash = ?",
    hash,
  );
  expect(task?.state).toBe("failed");
  expect(task?.next_attempt_at).toBeLessThan(Date.now() + MINUTE_MS);
});
