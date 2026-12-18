import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { executeClaimed } from "../src/core/compose/jobs.ts";
import { Instance } from "./instance.ts";
import { insertedXItem, xAddressOf } from "./x-intake-fixtures.ts";
import { commentCount, itemRow, verificationRow } from "./x-intake-rows.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { xClient } from "./x-thread-client.ts";
import {
  claimedBeforeNewerAnswer,
  claimsAroundNewerAnswer,
  dueKindsBesideVerification,
  jobAfterNewerAnswer,
  storedUnreadably,
  storedWaiting,
} from "./x-verify-claim-fixtures.ts";
import {
  QUOTED_WORDS,
  allJudged,
  quoting,
  storedForVerification,
  valueOf,
  verificationEnded,
} from "./x-verify-job-fixtures.ts";

const BROKEN = "1000000000000000006";
const CLAIMED = "1000000000000000007";
const DIGESTED = "1000000000000000008";
const RESTARTED = "1000000000000000009";
const TAKEN_OVER = "1000000000000000041";
const QUOTED = "1000000000000000042";
const QUOTING = "1000000000000000043";
const NAMED = "1000000000000000044";
const WORDLESS = "1000000000000000045";

describe("a verification job ends its own stored row and no newer one", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  after(() => instance.close());

  it("ends the Item as unreadable and forgets a stored row that cannot be read", async () => {
    const itemId = insertedXItem(instance, BROKEN);

    await storedUnreadably(instance, itemId, BROKEN, valueOf(BROKEN));
    await instance.settledItem(itemId);

    assert.equal(itemRow(instance, itemId).fetch_result, "unreadable");
    assert.equal(verificationRow(instance, itemId), undefined);
  });

  it("keeps a thread that was stored after the job was claimed when that job ends out of attempts", async () => {
    const itemId = insertedXItem(instance, CLAIMED);
    const claimed = await claimedBeforeNewerAnswer(instance, itemId, CLAIMED, valueOf(CLAIMED));

    assert.ok(claimed !== null && "itemId" in claimed);
    assert.equal(claimed.itemId, itemId);

    await executeClaimed(instance.core, claimed);
    await instance.settledItem(itemId);

    assert.equal(itemRow(instance, itemId).fetch_result, "ok");
    assert.equal(commentCount(instance, itemId), valueOf(CLAIMED).replies.length);
    assert.equal(verificationRow(instance, itemId), undefined);
  });

  it("keeps a Digest job waiting while a verification of the Item is open", async () => {
    const itemId = insertedXItem(instance, DIGESTED);

    assert.deepEqual(
      await dueKindsBesideVerification(instance, itemId, DIGESTED, valueOf(DIGESTED)),
      ["x_verify"],
    );
  });

  it("starts a waiting job over when a newer answer is stored for the Item", async () => {
    const itemId = insertedXItem(instance, RESTARTED);
    const job = await jobAfterNewerAnswer(instance, itemId, RESTARTED, valueOf(RESTARTED));

    assert.deepEqual([job?.attempts, job?.waitReason], [0, null]);
    assert.ok((job?.nextAttemptAt ?? Infinity) <= Date.now());
  });

  it("leaves out a quoted post that X reported gone while a job waited with a thread that holds it", async () => {
    const { content, value } = quoting(QUOTING, QUOTED);
    const { id } = await xClient(instance).saved({ url: xAddressOf(QUOTING), content });

    await instance.settledItem(id);
    assert.equal((await instance.detail(id)).postText?.includes(QUOTED_WORDS), true);
    await storedWaiting(instance, id, QUOTING, value);
    await appliedUnderLease(instance, [{ id: QUOTED, action: "delete" }], Date.now());
    await verificationEnded(instance, id);

    assert.equal(verificationRow(instance, id), undefined);
    assert.equal((await instance.detail(id)).postText?.includes(QUOTED_WORDS), false);
  });

  it("takes the title and its search part from the text that stays when they named a quoted post that X reports gone", async () => {
    const itemId = insertedXItem(instance, WORDLESS);
    const { value } = quoting(WORDLESS, NAMED);
    const naming = () => [
      instance.database.rowCount("items", "id = ? and title like '%carol%'", itemId),
      instance.database.rowCount(
        "search_parts",
        "item_id = ? and kind = 'title' and body like '%carol%'",
        itemId,
      ),
    ];

    await storedForVerification(
      instance,
      itemId,
      WORDLESS,
      { ...value, post: { ...value.post, text: "" } },
      { judged: allJudged(value) },
    );
    await instance.settledItem(itemId);
    assert.deepEqual(naming(), [1, 1]);
    await appliedUnderLease(instance, [{ id: NAMED, action: "delete" }], Date.now());

    assert.deepEqual(naming(), [0, 0]);
  });
});

describe("a verification job claimed again after a newer answer", () => {
  let instance: Instance;

  before(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  after(() => instance.close());

  it("writes under file keys that the claim it replaced did not hold", async () => {
    const itemId = insertedXItem(instance, TAKEN_OVER);
    const [first, second] = await claimsAroundNewerAnswer(
      instance,
      itemId,
      TAKEN_OVER,
      valueOf(TAKEN_OVER),
    );

    assert.ok(first?.kind === "x_verify" && second?.kind === "x_verify");
    assert.deepEqual([first.itemId, second.itemId], [itemId, itemId]);
    assert.notEqual(second.attemptKey, first.attemptKey);
    assert.notEqual(second.imagePrefix, first.imagePrefix);
  });
});
