import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { Instance, SECRET_KEY } from "./instance.ts";
import { saveProvider, until } from "./library-fixtures.ts";
import { xAddressOf, insertedXItem, latestFetchJob } from "./x-intake-fixtures.ts";
import { commentCount, itemRow, verificationRow, verifyJobStates } from "./x-intake-rows.ts";
import { xClient } from "./x-thread-client.ts";
import { authored, reply, thread } from "./x-thread-fixtures.ts";
import {
  allJudged,
  storedForVerification,
  valueOf,
  withOneReply,
} from "./x-verify-job-fixtures.ts";
import { WITHDRAWN_DIGEST, withdrawalTopic } from "./x-withdraw-fixtures.ts";

const FRESH = "1000000000000000002";
const REFUSED = "1000000000000000003";
const KEPT = "1000000000000000004";
const PASTED = "1000000000000000005";

describe("a thread waits as stored state until every post of it was judged, and is shown only then", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  after(() => instance.close());

  it("publishes the verified thread and its Digest, then clears its Topic overview when X reports the post gone", async () => {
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

    const text = `About the X Item [${String(itemId)}]`;
    const { kept, readPage, revision, withdraw } = await withdrawalTopic(verified, text);
    const beforeWithdrawal = await readPage();
    const previousRevision = revision();

    assert.equal(beforeWithdrawal.overview.text, text);
    assert.equal(beforeWithdrawal.overview.state, "idle");
    await saveProvider(verified);
    assert.deepEqual(await withdraw(FRESH), { kind: "applied", removed: 1, refreshed: 0 });

    const page = await until(
      "the old coverage is cleared",
      readPage,
      ({ overview }) => overview.builtFrom === 0,
    );
    assert.deepEqual(
      page.items.map(({ id }) => id),
      [kept],
    );
    assert.equal(page.overview.text, null);
    assert.equal(page.overview.provider, true);
    assert.equal(page.overview.state, "pending");
    assert.equal(revision(), previousRevision + 2);
    assert.equal((await verified.detail(itemId)).xNote, "x-post-absent");
  });

  it("offers Try again on a Link-only Item when X rejects a root with no CLI attempt count", async () => {
    const itemId = insertedXItem(instance, REFUSED);
    const value = valueOf(REFUSED);

    await storedForVerification(instance, itemId, REFUSED, value, {
      judged: allJudged(value, { [REFUSED]: "rejected" }),
    });

    const item = itemRow(instance, itemId);

    assert.deepEqual([item.fetch_result, item.reason], ["unreadable", null]);
    const detail = await instance.detail(itemId);

    assert.equal(detail.xNote, "x-unconfirmed");
    assert.equal(detail.retry, "paste");
    assert.equal(detail.digestOutcome, "none");
    assert.equal(commentCount(instance, itemId), 0);
    assert.equal(verificationRow(instance, itemId), undefined);
  });

  it("retries a refused CLI root within the fetch budget and keeps any published thread", async () => {
    const { saved } = xClient(instance);
    const cases = [
      { id: "1000000000000000701", attempts: 0, delay: 30_000, refresh: false },
      { id: "1000000000000000702", attempts: 1, delay: 120_000, refresh: false },
      { id: "1000000000000000703", attempts: 2, delay: null, refresh: false },
      { id: "1000000000000000704", attempts: 2, delay: null, refresh: true },
    ];

    await Promise.all(
      cases.map(async ({ id, attempts, delay, refresh }) => {
        const itemId = refresh
          ? (await saved({ url: xAddressOf(id), content: JSON.stringify(authored(id)) })).id
          : insertedXItem(instance, id);
        const previous = await instance.detail(itemId);
        const candidate = withOneReply(id);
        const started = Date.now();

        await storedForVerification(instance, itemId, id, candidate, {
          judged: { [id]: "rejected" },
          cliAttempts: attempts,
        });

        const item = await instance.detail(itemId);
        assert.equal(item.postText, previous.postText);
        assert.deepEqual(item.comments, previous.comments);
        assert.equal(verificationRow(instance, itemId), undefined);

        if (delay === null) {
          assert.equal(item.status, "ready");
          assert.equal(item.fetch, "unreadable");
          assert.equal(item.xNote, "x-unconfirmed");
          assert.equal(item.retry, refresh ? null : "paste");
        } else {
          assert.equal(item.status, "processing");
          assert.equal(item.wait?.reason, "x-reread");
          const fetch = await latestFetchJob(instance, itemId);
          assert.equal(fetch.state, "queued");
          assert.equal(fetch.attempts, attempts + 1);
          assert.ok(
            fetch.nextAttemptAt >= started + delay && fetch.nextAttemptAt <= Date.now() + delay,
          );
        }
      }),
    );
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
});
