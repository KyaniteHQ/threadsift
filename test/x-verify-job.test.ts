import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { Instance, SECRET_KEY } from "./instance.ts";
import { saveProvider, until } from "./library-fixtures.ts";
import { xAddressOf, insertedXItem } from "./x-intake-fixtures.ts";
import {
  commentCount,
  countedDatabaseCalls,
  itemRow,
  verificationRow,
  verifyJobStates,
} from "./x-intake-rows.ts";
import { xClient } from "./x-thread-client.ts";
import { authored, reply, thread } from "./x-thread-fixtures.ts";
import {
  allJudged,
  boundedRefreshes,
  cappedCleanup,
  checkNowCases,
  interruptedDailyCheck,
  lateRuns,
  overlappingDailyCheck,
  staleTakeover,
  storedForVerification,
  valueOf,
  withOneReply,
} from "./x-verify-job-fixtures.ts";
import {
  WITHDRAWN_DIGEST,
  heldWithdrawal,
  withdrawalTopic,
  withdrawnFiles,
} from "./x-withdraw-fixtures.ts";

const FRESH = "1000000000000000002";
const REFUSED = "1000000000000000003";
const KEPT = "1000000000000000004";
const PASTED = "1000000000000000005";
const HELD = "1000000000000000006";
const HELD_LATER = "1000000000000000007";
const HELD_LISTING = "1000000000000000008";
const WITHDRAWAL_CALLS = 14;
const DAILY_CALLS = [216, 17, 18];
const TAKEN_OVER = { state: "done", looked: 21, removed: 1, refreshed: 20, cursor: null };
const SPLIT_LOOKUP = { removed: 101, refreshed: 2, absent: 1, fetches: 0 };
const ONE_REMOVED = { state: "done", looked: 1, removed: 1, refreshed: 0, cursor: null };
const LATE = { applying: "running", completed: "running", waiting: "failed" };
const SUPERSEDED = { removed: [3, 0], refreshed: [0, 0], fetches: 0, absent: 2 };

describe("a thread waits as stored state until every post of it was judged, and is shown only then", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  after(() => instance.close());

  it("publishes the verified thread and its Digest, then clears its Topic overview and deletes the files the withdrawal cleared at once, keeping a key a row names again, when X reports the post gone, and deletes no file while a Restore holds the library, also when the Restore takes it during the Item's delete or after the retired Export's objects are listed", async (t) => {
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
    const { kept, readPage, readToday, revision, withdraw } = await withdrawalTopic(verified, text);
    const beforeWithdrawal = await readPage();
    const previousRevision = revision();

    assert.equal((await readToday()).first.older?.id, itemId);
    assert.equal(beforeWithdrawal.overview.text, text);
    assert.equal(beforeWithdrawal.overview.state, "idle");
    await saveProvider(verified);

    const counted = await countedDatabaseCalls(t, verified);
    const withdrawn = await withdrawnFiles(t, verified, itemId, () =>
      counted(() => withdraw(FRESH)),
    );

    assert.deepEqual(withdrawn.answer.value, ONE_REMOVED);
    assert.equal(withdrawn.answer.calls, WITHDRAWAL_CALLS);
    assert.equal(withdrawn.withdrawn, null);
    assert.equal(withdrawn.reclaimed, withdrawn.image);
    assert.equal(withdrawn.unclaimed, null);
    assert.ok(withdrawn.listed.includes(withdrawn.late), withdrawn.listed.join(", "));

    assert.equal((await readToday()).first.older?.id, kept);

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

    const interrupted = await interruptedDailyCheck(t, verified, counted);

    assert.equal(interrupted.selected, interrupted.ids);
    assert.deepEqual(
      interrupted.invocations.map(({ state, looked, removed, refreshed }) => [
        state,
        looked,
        removed,
        refreshed,
      ]),
      [
        ["running", interrupted.ids, 100, 1],
        ["running", interrupted.ids, 101, 1],
        ["done", interrupted.ids, 103, 2],
      ],
    );
    assert.deepEqual(
      interrupted.invocations.map(({ calls }) => calls),
      DAILY_CALLS,
    );

    const overlapping = await overlappingDailyCheck(verified);

    assert.deepEqual(
      [overlapping.owned, overlapping.state, overlapping.looked, overlapping.removed],
      [1, "done", overlapping.ids, overlapping.ids],
    );

    const refreshes = await boundedRefreshes(verified, counted);

    assert.deepEqual(
      refreshes.steps.map(({ state, refreshed, cursor }) => [state, refreshed, cursor === null]),
      [
        ["running", 20, false],
        ["running", 40, false],
        ["done", refreshes.ids, true],
      ],
    );

    assert.deepEqual(await cappedCleanup(verified), { exports: 3, left: 2 });
    assert.deepEqual(await staleTakeover(verified), { taken: true, ...TAKEN_OVER });
    assert.deepEqual(await lateRuns(verified), LATE);

    const cases = await checkNowCases(verified, counted);
    const { upgraded, chain, lookups } = cases;

    assert.deepEqual(cases.split, SPLIT_LOOKUP);
    assert.deepEqual([upgraded.state, chain.state, cases.held.state], ["done", "done", "done"]);
    assert.deepEqual([upgraded.sent, upgraded.looked], [upgraded.expected, 3]);
    assert.deepEqual([chain.sent, chain.removed, chain.refreshed], [chain.expected, 1, 1]);
    assert.deepEqual([cases.held.sent, cases.held.removed], [cases.held.expected, 2]);
    assert.deepEqual([cases.held.whileHeld.looked, cases.held.whileHeld.removed], [3, 0]);
    assert.deepEqual(cases.superseded, SUPERSEDED);
    assert.ok(lookups.lookups > 0 && lookups.lookups < lookups.posts, String(lookups.lookups));
    assert.ok(lookups.used <= lookups.limit, String(lookups.used));

    const held = await heldWithdrawal(t, verified, insertedXItem(verified, HELD), {
      during: "batch",
      withdraw: () => withdraw(HELD),
    });

    assert.deepEqual(held.answer, ONE_REMOVED);
    assert.deepEqual(held.kept, [held.text, held.exported]);

    const heldLater = await heldWithdrawal(t, verified, insertedXItem(verified, HELD_LATER), {
      during: "delete",
      withdraw: () => withdraw(HELD_LATER),
    });

    assert.deepEqual(heldLater.answer, ONE_REMOVED);
    assert.deepEqual(heldLater.kept, [heldLater.exported]);
    assert.equal(heldLater.exportListed, false);

    const heldListing = await heldWithdrawal(t, verified, insertedXItem(verified, HELD_LISTING), {
      during: "listing",
      withdraw: () => withdraw(HELD_LISTING),
    });

    assert.deepEqual(heldListing.answer, ONE_REMOVED);
    assert.deepEqual(heldListing.kept, [heldListing.exported]);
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
});
