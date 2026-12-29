import assert from "node:assert/strict";

import { eq, sql } from "drizzle-orm";
import { afterEach, beforeEach, describe, it } from "vitest";

import { xVerifications } from "../src/core/schema/schema.ts";
import { verificationOf } from "../src/core/x-verifications/x-verification-read.ts";
import {
  verificationAdvanced,
  verificationDropped,
  verificationEnded,
  verificationStarted,
} from "../src/core/x-verifications/x-verification-rows.ts";
import { instanceDatabase } from "./instance-database.ts";
import { storedItem } from "./reading-fixtures.ts";
import { DIGEST } from "./x-thread-client.ts";
import { valueOf, withOneReply } from "./x-verify-stored-fixtures.ts";

const POST = "1000000000000000901";
const FIRST = valueOf(POST);
const SECOND = withOneReply(POST);

describe("the stored check of an X thread", () => {
  let stored: ReturnType<typeof instanceDatabase>;
  let itemId: number;
  let beside: number;

  beforeEach(async () => {
    stored = instanceDatabase();
    itemId = await storedItem(stored.db);
    beside = await storedItem(stored.db);

    for (const id of [itemId, beside]) {
      await verificationStarted(stored.db, id, {
        thread: FIRST,
        judged: { [POST]: "verified" },
        digest: JSON.stringify(DIGEST),
      });
    }
  });

  afterEach(async () => {
    assert.deepEqual(await stateOf(beside), {
      revision: 0,
      replies: FIRST.replies.length,
      judged: { [POST]: "verified" },
      digest: DIGEST.title,
    });
    stored[Symbol.dispose]();
  });

  const stateOf = async (id = itemId) => {
    const read = await verificationOf(stored.db, id);

    if (read.kind !== "readable") return read.kind;

    const { revision, thread, judged, digest } = read.verification;

    return {
      revision,
      replies: thread.replies.length,
      judged,
      digest: digest?.title ?? null,
    };
  };

  it("keeps its revision and its Digest when a step saves the next thread and verdicts", async () => {
    await verificationAdvanced(
      stored.db,
      { itemId, revision: 0 },
      { thread: SECOND, judged: { [POST]: "rejected" } },
    );

    assert.deepEqual(await stateOf(), {
      revision: 0,
      replies: 1,
      judged: { [POST]: "rejected" },
      digest: DIGEST.title,
    });
  });

  it("starts again with a higher revision and nothing of the old thread, verdicts or Digest", async () => {
    await verificationStarted(stored.db, itemId, { thread: SECOND, judged: {}, digest: null });

    const restarted = { revision: 1, replies: 1, judged: {}, digest: null };

    assert.deepEqual(await stateOf(), restarted);
    await verificationAdvanced(
      stored.db,
      { itemId, revision: 0 },
      { thread: FIRST, judged: { [POST]: "verified" } },
    );
    assert.deepEqual(await stateOf(), restarted, "a step of the old check");
  });

  it("is unreadable when its stored thread or verdicts are not whole", async () => {
    const { images: _images, ...bare } = FIRST.post;
    const imageless = JSON.stringify({ ...FIRST, post: bare });

    for (const written of [
      { thread: "{" },
      { thread: imageless },
      { judged: sql`'{"1":"maybe"}'` },
    ]) {
      await verificationStarted(stored.db, itemId, { thread: FIRST, judged: {}, digest: null });
      await stored.db.update(xVerifications).set(written).where(eq(xVerifications.itemId, itemId));

      assert.equal(await stateOf(), "unreadable");
    }

    assert.deepEqual(await verificationOf(stored.db, itemId), { kind: "unreadable", revision: 3 });
  });

  it("goes on without a Digest that it cannot read", async () => {
    await stored.db
      .update(xVerifications)
      .set({ digest: "{}" })
      .where(eq(xVerifications.itemId, itemId));

    assert.deepEqual(await stateOf(), {
      revision: 0,
      replies: FIRST.replies.length,
      judged: { [POST]: "verified" },
      digest: null,
    });
  });

  it("ends only for the revision that the outcome saw", async () => {
    await verificationEnded(stored.db, { itemId, revision: null });
    await verificationEnded(stored.db, { itemId, revision: 1 });
    assert.notEqual(await stateOf(), "missing");

    await verificationEnded(stored.db, { itemId, revision: 0 });
    assert.equal(await stateOf(), "missing");
  });

  it("is dropped whatever its revision when the Item gets other content", async () => {
    await verificationStarted(stored.db, itemId, { thread: SECOND, judged: {}, digest: null });
    await verificationDropped(stored.db, sql`${itemId}`);

    assert.equal(await stateOf(), "missing");
  });
});
