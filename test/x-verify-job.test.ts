import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { HANDLERS } from "../src/core/compose/job-handlers.ts";
import { MAX_ATTEMPTS, RETRY_DELAYS_MS } from "../src/core/contract/job-contract.ts";
import { HOUR_MS } from "../src/core/contract/time-units.ts";
import type { XThreadValue } from "../src/core/contract/x-wire.ts";
import { jobEngine } from "../src/core/jobs/job-engine.ts";
import { networkResponseOf, wireResponseOf } from "../src/core/kernel/network.ts";
import { queuedVerification, savedProgress } from "../src/features/x/core/x-verify-store.ts";
import { atClock } from "./clock-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { jobRow } from "./job-fixtures.ts";
import { until } from "./library-fixtures.ts";
import { xAddressOf, insertedXItem } from "./x-intake-fixtures.ts";
import { commentCount, itemRow, verificationRow, verifyJobStates } from "./x-intake-rows.ts";
import { xClient } from "./x-thread-client.ts";
import { authored, reply, thread } from "./x-thread-fixtures.ts";
import {
  allJudged,
  storedForVerification,
  valueOf,
  withOneReply,
} from "./x-verify-stored-fixtures.ts";
import { WITHDRAWN_DIGEST } from "./x-withdraw-fixtures.ts";

const FRESH = "1000000000000000002";
const REFUSED = "1000000000000000003";
const KEPT = "1000000000000000004";
const REPLACED = "1000000000000000006";
const PASTED = "1000000000000000005";
const SILENT = "1000000000000000007";
const STOPPED = "1000000000000000008";

const { claimDue, executeClaimed } = jobEngine(HANDLERS);

const refusing = () =>
  Promise.resolve(networkResponseOf(wireResponseOf(new Response(null, { status: 503 }))));

describe("a thread waits as stored state until every post of it was judged, and is shown only then", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("publishes the verified thread and its Digest, and leaves a rejected reply as a stub", async () => {
    await using cleanup = new AsyncDisposableStack();
    const verified = await Instance.start({ secretKey: SECRET_KEY });
    cleanup.defer(() => verified.close());
    await verified.setUp();

    const itemId = insertedXItem(verified, FRESH);
    const value = valueOf(FRESH);
    const [first] = value.replies;
    await storedForVerification(verified, itemId, FRESH, value, {
      judged: allJudged(value, { [first?.id ?? ""]: "rejected" }),
      digest: JSON.stringify(WITHDRAWN_DIGEST),
    });

    const detail = await until(
      `Item ${String(itemId)} has a Digest title`,
      () => verified.detail(itemId),
      ({ digestTitle }) => digestTitle !== null,
    );

    const item = itemRow(verified, itemId);

    assert.deepEqual([item.fetch_result, item.reason], ["ok", null]);
    assert.equal(detail.digestTitle, WITHDRAWN_DIGEST.title);
    assert.equal(detail.comments.received, value.replies.length - 1);
    assert.equal(detail.comments.nodes.at(-1)?.kind, "more");
    assert.equal(verificationRow(verified, itemId), undefined);
  });

  it("offers Try again on a Link-only Item when X rejects the root post", async () => {
    const itemId = insertedXItem(instance, REFUSED);
    const value = valueOf(REFUSED);

    await storedForVerification(instance, itemId, REFUSED, value, {
      judged: allJudged(value, { [REFUSED]: "rejected" }),
    });

    const item = itemRow(instance, itemId);

    assert.deepEqual([item.fetch_result, item.reason], ["unreadable", null]);
    const detail = await instance.detail(itemId);

    assert.equal(detail.status, "ready");
    assert.equal(detail.xNote, "x-unconfirmed");
    assert.equal(detail.retry, "paste");
    assert.equal(detail.digestOutcome, "none");
    assert.equal(commentCount(instance, itemId), 0);
    assert.equal(verificationRow(instance, itemId), undefined);
  });

  it("keeps the published thread of a refreshed Item when X rejects its root", async () => {
    const { saved } = xClient(instance);
    const id = "1000000000000000704";
    const { id: itemId } = await saved({
      url: xAddressOf(id),
      content: JSON.stringify(authored(id)),
    });
    const previous = await instance.detail(itemId);

    await storedForVerification(instance, itemId, id, withOneReply(id), {
      judged: { [id]: "rejected" },
    });

    const item = await instance.detail(itemId);
    assert.equal(item.postText, previous.postText);
    assert.deepEqual(item.comments, previous.comments);
    assert.equal(verificationRow(instance, itemId), undefined);
    assert.equal(item.status, "ready");
    assert.equal(item.fetch, "unreadable");
    assert.equal(item.xNote, "x-unconfirmed");
    assert.equal(item.retry, null);
  });

  it("keeps the saved thread and ends unreadable when the verified thread has fewer replies than the saved one", async () => {
    const { saved, itemIdOf } = xClient(instance);

    await saved({ url: xAddressOf(KEPT), content: JSON.stringify(authored(KEPT)) });

    const itemId = itemIdOf(KEPT);
    const receivedBefore = (await instance.detail(itemId)).comments.received;
    const fewer = withOneReply(KEPT);

    await storedForVerification(instance, itemId, KEPT, fewer, { judged: allJudged(fewer) });

    assert.equal(itemRow(instance, itemId).fetch_result, "unreadable");
    const detail = await instance.detail(itemId);
    assert.equal(detail.xNote, "x-fewer-replies");
    assert.equal(detail.comments.received, receivedBefore);
  });

  it("drops the stored thread and its job when content is saved for the Item while the job waits, so the saved content stays", async () => {
    const { saved } = xClient(instance);
    const itemId = insertedXItem(instance, PASTED);
    const stored = valueOf(PASTED);

    await storedForVerification(instance, itemId, PASTED, stored, {
      judged: allJudged(stored),
      waiting: true,
    });

    assert.deepEqual(
      verifyJobStates(instance, itemId).map(({ state }) => state),
      ["queued"],
    );

    const pasted = thread([reply(1_000_000_000_000_000_041n, PASTED)], { id: PASTED });

    await saved({ url: xAddressOf(PASTED), content: JSON.stringify(pasted) });
    await instance.settledItem(itemId);

    assert.deepEqual(
      verifyJobStates(instance, itemId).map(({ state }) => state),
      ["done"],
    );
    assert.equal(verificationRow(instance, itemId), undefined);
    assert.equal(commentCount(instance, itemId), 1);
  });

  it("gives a thread up when its job stopped three times without an end", async () => {
    const itemId = insertedXItem(instance, STOPPED);

    await storedForVerification(instance, itemId, STOPPED, valueOf(STOPPED), {
      judged: { [STOPPED]: "verified" },
      waiting: true,
    });

    const id = instance.database.count("select id as n from jobs where item_id = ?", itemId);

    let now = Date.now();
    const claimLater = async () => {
      now += HOUR_MS;

      const job = await atClock(
        () => now,
        () => claimDue(instance.core.db, id),
      );

      assert.ok(job !== null);

      return job;
    };

    for (let claims = 0; claims < MAX_ATTEMPTS; claims += 1) await claimLater();

    await executeClaimed(instance.core, await claimLater());

    assert.equal(jobRow(instance, id).state, "done");
    assert.equal(verificationRow(instance, itemId), undefined);
    assert.equal((await instance.detail(itemId)).xNote, "x-unconfirmed");
  });

  it("does not store the verdicts on a thread that a newer one replaced while X was asked", async () => {
    const itemId = insertedXItem(instance, REPLACED);
    const { db } = instance.core;
    const first = valueOf(REPLACED);
    const second = withOneReply(REPLACED);
    const queued = (value: XThreadValue) =>
      queuedVerification(db, {
        itemId,
        address: xAddressOf(REPLACED),
        thread: value,
        digest: null,
      });

    await db.batch(queued(first));
    await db.batch(queued(second));

    const before = verificationRow(instance, itemId);

    await db.batch([savedProgress(db, itemId, 0, allJudged(first), first)]);

    assert.equal(before?.revision, 1);
    assert.deepEqual(verificationRow(instance, itemId), before);
  });

  it("asks X again after the retry delay while X does not answer, and gives the thread up after the third time", async () => {
    const itemId = insertedXItem(instance, SILENT);
    const value = valueOf(SILENT);
    const ports = {
      ...instance.core,
      network: {
        request: () => Promise.resolve(new Response(null, { status: 503 })),
        get: refusing,
        post: refusing,
      },
    };

    await storedForVerification(instance, itemId, SILENT, value, {
      judged: { [SILENT]: "verified" },
      waiting: true,
    });

    const id = instance.database.count("select id as n from jobs where item_id = ?", itemId);
    const first = Date.now() + HOUR_MS;
    const second = first + RETRY_DELAYS_MS[0];
    const third = second + RETRY_DELAYS_MS[1];
    const askedAt = (now: number) =>
      atClock(
        () => now,
        async () => {
          const job = await claimDue(instance.core.db, id);

          assert.ok(job !== null);
          await executeClaimed(ports, job);

          const { attempts, next_attempt_at: next, wait_reason: wait } = jobRow(instance, id);

          return [attempts, next, wait];
        },
      );

    instance.database.exec("update jobs set next_attempt_at = ? where id = ?", first, id);
    assert.deepEqual(await askedAt(first), [1, second, "x-verify"]);
    assert.deepEqual(JSON.parse(verificationRow(instance, itemId)?.judged ?? "null"), {
      [SILENT]: "verified",
    });
    assert.deepEqual(await askedAt(second), [2, third, "x-verify"]);
    assert.notEqual(verificationRow(instance, itemId), undefined);
    await askedAt(third);
    assert.equal(jobRow(instance, id).state, "done");
    assert.equal(verificationRow(instance, itemId), undefined);
    assert.equal((await instance.detail(itemId)).xNote, "x-unconfirmed");
  });
});
