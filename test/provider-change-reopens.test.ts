import { afterEach, beforeEach, expect, it, onTestFinished, vi } from "vitest";
import { z } from "zod";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { HOUR_MS, MINUTE_MS } from "../src/core/contract/time-units.ts";
import { networkResponseOf, wireResponseOf } from "../src/core/kernel/network.ts";
import { newCallbackCredential } from "../src/features/ai/core/callback-credential.ts";
import { DIGEST_INSTRUCTIONS } from "../src/features/digest/core/digest-prompt.ts";
import { openJobOfKind, saveBot, selectGrokBot } from "./bot-task-fixtures.ts";
import { chatModel } from "./chat-model.ts";
import { PATH } from "./grok-bot-fixtures.ts";
import { generationOf } from "./grok-bot-provider-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { saveProvider, until } from "./library-fixtures.ts";
import { listening } from "./loopback-server.ts";
import { DIGEST, hopThreadOf, toolsOf } from "./one-hop-fixtures.ts";
import { redditAddressOf } from "./reader-thread-fixtures.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { fullXItem } from "./x-withdraw-item.ts";

const ANSWER = { ...DIGEST, keptComments: [] };

let instance: Instance;

beforeEach(async () => {
  instance = await Instance.start({ secretKey: SECRET_KEY });
  await instance.setUp();
});

afterEach(() => {
  vi.restoreAllMocks();

  return instance.close();
});

async function served<Server extends Awaited<ReturnType<typeof listening>>>(
  starting: Promise<Server>,
): Promise<Server> {
  const server = await starting;

  onTestFinished(() => server.stop());

  return server;
}

const workingModel = () =>
  served(
    chatModel(({ instructions }) => (instructions.startsWith(DIGEST_INSTRUCTIONS) ? ANSWER : null)),
  );

async function pasted(id: string, selftext = "Text.", digest: typeof DIGEST | null = null) {
  const { item } = await toolsOf(instance).paste(
    redditAddressOf(id),
    hopThreadOf(id, { selftext }),
    digest,
  );

  return item.id;
}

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

it("asks the new Provider when the refusal of the old key arrives after the save", async () => {
  const good = await workingModel();
  const old = await served(
    listening(async () => {
      await saveProvider(instance, `${good.url}/v1`);

      return Response.json({}, { status: 401 });
    }),
  );
  await saveProvider(instance, `${old.url}/v1`);
  const itemId = await pasted("latekey");

  await digested(itemId);

  expect(marker(itemId)).toBeNull();
});

it("does not wait out the pause of the old Provider after another is saved", async () => {
  const good = await workingModel();
  const old = await served(
    listening(() => Response.json({}, { status: 429, headers: { "retry-after": "86400" } })),
  );
  await saveProvider(instance, `${old.url}/v1`);
  const itemId = await pasted("pause");
  await until(
    "the pause of the old Provider",
    () =>
      instance.database.rowCount(
        "jobs",
        "kind = 'digest' and state = 'queued' and next_attempt_at > ?",
        Date.now() + HOUR_MS,
      ),
    (count) => count === 1,
  );

  await saveProvider(instance, `${good.url}/v1`);

  await digested(itemId);
});

it("makes the Digest of a text that changed while no Provider was saved", async () => {
  const itemId = await pasted("unset", "Text.", DIGEST);
  await instance.settledItem(itemId);
  await pasted("unset", "Another text altogether.");
  await instance.settledItem(itemId);
  expect(marker(itemId)).toBe("provider-unset");

  const good = await workingModel();
  await saveProvider(instance, `${good.url}/v1`);

  await digested(itemId);
  expect(marker(itemId)).toBeNull();
});

it("opens the refused Digests again when a new Grok Bot key is saved", async () => {
  const itemId = await pasted("botkey", "Text.", DIGEST);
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
