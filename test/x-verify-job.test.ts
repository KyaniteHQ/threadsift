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
  editedPassage,
  lateTick,
  newerThread,
  refilledPassage,
  stagedDailyCheck,
  storedForVerification,
  valueOf,
  withOneReply,
} from "./x-verify-job-fixtures.ts";
import {
  WITHDRAWN_DIGEST,
  filedXItem,
  heldAfterFirstDelete,
  heldWithdrawal,
  withdrawalStates,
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
const WHOLE = ["1000000000000000009", "1000000000000000010", "1000000000000000011"];
const STOPPED = ["1000000000000000012", "1000000000000000013", "1000000000000000014"];
const WITHDRAWAL_CALLS = 9;
const CALLS_PER_WITHDRAWN_ITEM = 3;
const WITHDRAWN_STATE = { generation: 1, cleared: 1, files: 0 };

describe("a thread waits as stored state until every post of it was judged, and is shown only then", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  after(() => instance.close());

  it("publishes the verified thread and its Digest, then clears its Topic overview and deletes the files the withdrawal cleared at once, keeping a key a row names again, when X reports the post gone, and deletes no file while a Restore holds the library, also when the Restore takes it during the Item's delete or after the retired Export's objects are listed, and applies only the withdrawals left after a hold stopped a batch partway, and the check then shows what both calls removed, counts a passage once when a late batch finds it replaced or its edited Item is planned again, clears a newer thread only when it still holds the deleted passage, and commits no withdrawal after the check ended", async (t) => {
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
    const { kept, readPage, readToday, revision, withdraw, withdrawIn, checkedIn } =
      await withdrawalTopic(verified, text);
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

    assert.deepEqual(withdrawn.answer.value, {
      kind: "applied",
      removed: 1,
      refreshed: 0,
      edited: 0,
    });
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

    const held = await heldWithdrawal(t, verified, insertedXItem(verified, HELD), {
      during: "batch",
      withdraw: () => withdraw(HELD),
    });

    assert.deepEqual(held.answer, { kind: "applied", removed: 1, refreshed: 0, edited: 0 });
    assert.deepEqual(held.kept, [held.text, held.exported]);

    const heldLater = await heldWithdrawal(t, verified, insertedXItem(verified, HELD_LATER), {
      during: "delete",
      withdraw: () => withdraw(HELD_LATER),
    });

    assert.deepEqual(heldLater.answer, { kind: "applied", removed: 1, refreshed: 0, edited: 0 });
    assert.deepEqual(heldLater.kept, [heldLater.exported]);
    assert.equal(heldLater.exportListed, false);

    const heldListing = await heldWithdrawal(t, verified, insertedXItem(verified, HELD_LISTING), {
      during: "listing",
      withdraw: () => withdraw(HELD_LISTING),
    });

    assert.deepEqual(heldListing.answer, { kind: "applied", removed: 1, refreshed: 0, edited: 0 });
    assert.deepEqual(heldListing.kept, [heldListing.exported]);

    const filed = (ids: ReadonlyArray<string>) =>
      Promise.all(ids.map((id) => filedXItem(verified, insertedXItem(verified, id))));
    const whole = await filed(WHOLE);
    const stopped = await filed(STOPPED);

    assert.deepEqual(await withdraw(...WHOLE), {
      kind: "applied",
      removed: 3,
      refreshed: 0,
      edited: 0,
    });
    const uninterrupted = await withdrawalStates(verified, whole);
    assert.deepEqual(
      uninterrupted,
      Array.from(WHOLE, () => WITHDRAWN_STATE),
    );

    const check = stagedDailyCheck(verified);
    const withdrawStopped = () => withdrawIn(check.fence)(...STOPPED);

    assert.deepEqual(await heldAfterFirstDelete(t, verified, withdrawStopped), {
      kind: "held",
    });
    const partway = await withdrawalStates(verified, stopped);
    assert.deepEqual(
      partway.map(({ generation }) => generation).toSorted((a, b) => a - b),
      [0, 0, 1],
    );

    const resumed = await counted(withdrawStopped);

    assert.deepEqual(resumed.value, { kind: "applied", removed: 2, refreshed: 0, edited: 0 });
    assert.equal(resumed.calls, WITHDRAWAL_CALLS + CALLS_PER_WITHDRAWN_ITEM);
    assert.deepEqual(await withdrawalStates(verified, stopped), uninterrupted);

    const shown = await check.shownAfterEnd({ ...resumed.value, looked: STOPPED.length });

    assert.deepEqual(
      [shown.state, shown.looked, shown.removed, shown.refreshed],
      ["done", 3, 3, 0],
    );

    assert.deepEqual(await refilledPassage(t, verified, withdrawIn), [1, 1, 1]);
    assert.deepEqual(await editedPassage(verified, checkedIn), [1, 1, 1, 1]);
    const late = await lateTick(verified, withdrawIn);
    assert.deepEqual(late, ["superseded", "superseded", "superseded", 0, 1, 1]);
    const newer = (o: Parameters<typeof newerThread>[3]) => newerThread(t, verified, checkedIn, o);
    assert.deepEqual(await newer({ base: 50, replied: true }), [1, 0, 1, 0, 0]);
    assert.deepEqual(await newer({ base: 60, replied: true, scheduled: false }), [1, 0, 1, 0, 0]);
    assert.deepEqual(await newer({ base: 70, scheduled: false }), [0, 0, 1, 0, 0]);
    assert.deepEqual(await newer({ base: 80, edited: true }), [0, 1, 1, 0, 1]);
    assert.deepEqual(await newer({ base: 90, stillHeld: true }), [1, 1, 0, 0, 1]);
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
