import assert from "node:assert/strict";
import { afterEach, before, beforeEach, describe, it } from "node:test";
import type { TestContext } from "node:test";

import { RESTORE_SETTLE_MS } from "../src/core/contract/restore-contract.ts";
import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { Instance } from "./instance.ts";
import {
  CHANGED_TEXT,
  cancelledWhileHeld,
  doneAfterRetries,
  heldWrite,
  inFiles,
  itemKeys,
  keysAfterSweep,
  lateWriteZips,
  restoreAttemptFailures,
  settledOlderRestores,
  startedToFiles,
} from "./late-write-fixtures.ts";
import { until } from "./library-fixtures.ts";
import { heldOwnershipRead } from "./ownership-read-fixtures.ts";
import { restoreStatus } from "./restore-fixtures.ts";

const CLOCK_STEP_BACK_MS = 3 * MINUTE_MS;

describe("a cancelled Restore's files unit that writes late", () => {
  let zips: Awaited<ReturnType<typeof lateWriteZips>>;
  let target: Instance;

  before(async () => {
    zips = await lateWriteZips();
  });

  beforeEach(async () => {
    target = await Instance.start();
    await target.setUp();
  });

  afterEach(() => target.close());

  const holdingKey = (t: TestContext) =>
    heldWrite(t, target, (name) => name === zips.key && inFiles(target, 1));

  it("keeps a write that was in flight at the Cancel off the next Restore's post text file", async (t) => {
    const held = holdingKey(t);

    await cancelledWhileHeld(target, zips.first, held.reached);
    const updatedAt = target.database.count(
      "select updated_at as n from restores where state = 'cancelled'",
    );
    t.mock.method(Date, "now", () => updatedAt + 1);
    await startedToFiles(target, zips.second);
    const waiting = await restoreStatus(target);
    const nextAttempt = target.database.count(
      "select next_attempt_at as n from jobs where kind = 'restore' and state = 'queued'",
    );

    held.release();
    await held.landed;
    settledOlderRestores(target);
    await doneAfterRetries(target);

    assert.ok(waiting.state === "running" && waiting.phase === "files");
    assert.deepEqual(waiting.fileWait, { until: updatedAt + RESTORE_SETTLE_MS, minutesLeft: 12 });
    assert.equal(nextAttempt, waiting.fileWait.until);
    assert.equal((await target.detail(zips.itemId)).postText, CHANGED_TEXT);
  });

  it("starts no write after the Cancel once the next Restore is done, even when the clock steps back before the Cancel and forward past the wait and the unit's read of its Restore returns after the next Restore's cleanup, and starts no file operation once a read of its Restore that began before the unit deadline ends after it", async (t) => {
    const failed = restoreAttemptFailures(t);
    const held = heldWrite(t, target, (name) => name.startsWith("items/") && inFiles(target, 1));
    const read = heldOwnershipRead(t, target);
    const now = Date.now.bind(Date);
    let step = 0;

    const steppedBack = async () => {
      await held.reached;
      read.arm();
      held.release();
      await read.seen;
      step = -CLOCK_STEP_BACK_MS;
    };

    t.mock.method(Date, "now", () => now() + step);
    await cancelledWhileHeld(target, zips.first, steppedBack());
    await startedToFiles(target, zips.second);
    step = RESTORE_SETTLE_MS;
    read.watchDeadline();
    await doneAfterRetries(target);

    assert.deepEqual(read.deadline(), { watch: "off", pastDeadline: [] });

    const startedBefore = held.started.length;
    const failedBefore = failed().length;

    read.release();
    await until(
      "the late unit fails or starts another write",
      () => Promise.resolve(failed().length - failedBefore + held.started.length - startedBefore),
      (count) => count > 0,
    );

    assert.deepEqual(held.started.slice(startedBefore), []);
  });

  it("removes a late write that the next zip has no entry for, also when the next Restore's first files unit runs twice", async (t) => {
    const held = holdingKey(t);

    await cancelledWhileHeld(target, zips.first, held.reached);
    held.release();
    await held.landed;
    assert.ok((await itemKeys(target, zips.itemId)).includes(zips.key));

    const write = target.core.files.put.bind(target.core.files);
    let crashed = false;

    t.mock.method(target.core.files, "put", async (name: string, bytes: Uint8Array) => {
      if (!crashed && inFiles(target, 2)) {
        crashed = true;
        throw new Error("the first files unit stops after the clear");
      }

      await write(name, bytes);
    });
    await startedToFiles(target, zips.withoutKey);
    settledOlderRestores(target);
    await doneAfterRetries(target);

    assert.equal(crashed, true);
    assert.deepEqual(await itemKeys(target, zips.itemId), []);
    assert.ok((await itemKeys(target, zips.otherItemId)).includes(zips.otherKey));
  });

  it("leaves a late write after a Cancel with no next Restore to the file sweep, which removes it", async (t) => {
    const held = holdingKey(t);

    await cancelledWhileHeld(target, zips.first, held.reached);
    held.release();
    await held.landed;
    assert.ok((await itemKeys(target, zips.itemId)).includes(zips.key));

    assert.deepEqual(await keysAfterSweep(target, zips.itemId), []);
  });
});
