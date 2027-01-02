import assert from "node:assert/strict";

import { describe, it } from "vitest";
import type { TestContext } from "vitest";

import type { DismissNotice, LibraryNotice } from "../src/core/contract/notice-contract.ts";
import { DAY_MS, HOUR_MS, MINUTE_MS } from "../src/core/contract/time-units.ts";
import { WaitingLinksSchema } from "../src/core/contract/waiting-contract.ts";
import { noticeLineOf } from "../web/src/library/notice-text.ts";
import { createAgentToken } from "./agent-token.ts";
import { atClock } from "./clock-fixtures.ts";
import {
  copiedAfter,
  copiesIn,
  fakeBucket,
  heldOnce,
  libraryCopyingTo,
  tickAfter,
} from "./copy-bucket-fixtures.ts";
import { savedLibrary } from "./export-restore-fixtures.ts";
import { bytesOfKey, postTextKey } from "./file-store-fixtures.ts";
import { snapshotDatabase } from "./instance-database.ts";
import { ownerSessionCookie } from "./instance-session.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { NO_AI_ADDRESS, jobLoopIdle, paste, saveProvider } from "./library-fixtures.ts";
import { checkedByX, savedPost } from "./x-check-fixtures.ts";
import { xAddressOf } from "./x-intake-fixtures.ts";

const GONE = "1000000000000000801";

const ALSO_GONE = "1000000000000000802";

const allNotices = async (instance: Instance) =>
  (await instance.read("GET", "/api/waiting-links", WaitingLinksSchema)).notices;

const accessOf = async (instance: Instance) =>
  (await allNotices(instance)).find(({ notice }) => notice === "access");

const noticesOf = async (instance: Instance) =>
  (await allNotices(instance)).filter(({ notice }) => notice !== "access");

const noticesAt = (instance: Instance, now: number) =>
  atClock(
    () => now,
    () => noticesOf(instance),
  );

const textOf = (shown: LibraryNotice | undefined, now = Date.now()) =>
  shown === undefined ? undefined : noticeLineOf(shown, now).text;

async function dismiss(instance: Instance, shown: LibraryNotice | undefined) {
  assert.ok(shown !== undefined && "at" in shown);

  const { notice, at } = shown;
  const answer = await instance.send("POST", "/api/library-notices/dismiss", { notice, at });

  assert.equal(answer.status, 204, answer.body);
}

type StartOptions = Parameters<typeof Instance.start>[0];

async function started(t: TestContext, options: StartOptions = {}) {
  const instance = await Instance.start({ secretKey: SECRET_KEY, ...options });

  t.onTestFinished(() => instance.close());
  await instance.setUp();

  return instance;
}

async function withItem(t: TestContext, options: StartOptions = {}) {
  const instance = await started(t, options);

  await paste(instance, "a", { title: "One" });
  await instance.tick();

  return instance;
}

describe("the notices of the library page", () => {
  it("are none on a new Instance and while all works", async (t) => {
    const instance = await Instance.start({ fresh: true, secretKey: SECRET_KEY });

    t.onTestFinished(() => instance.close());
    await instance.setUp();
    assert.deepEqual(await allNotices(instance), []);
    await paste(instance, "a", { title: "One" });
    assert.deepEqual(await allNotices(instance), []);
    await instance.tick();
    assert.deepEqual(await allNotices(instance), []);
  });

  it("say that background work stopped, and since when, until it runs again", async (t) => {
    const instance = await withItem(t);
    const now = new Date(Date.now() + DAY_MS).setHours(12, 0, 0, 0);

    await atClock(
      () => now,
      () => instance.tick(),
    );

    const stoppedAt = now + 20 * MINUTE_MS;
    const [shown, ...others] = await noticesAt(instance, stoppedAt);

    assert.deepEqual(others, []);
    assert.ok(shown?.notice === "work-stopped" && shown.since !== null);
    assert.match(String(textOf(shown, stoppedAt)), /^Background work stopped today, /u);
    await atClock(
      () => stoppedAt,
      () => instance.tick(),
    );
    assert.deepEqual(await noticesAt(instance, stoppedAt), []);
  });

  it("say that the schedule never ran, once a saved Item is old enough", async (t) => {
    const instance = await started(t);

    await paste(instance, "a", { title: "One" });
    assert.deepEqual(await noticesOf(instance), []);
    assert.deepEqual(await noticesAt(instance, Date.now() + 20 * MINUTE_MS), [
      { notice: "work-stopped", since: null },
    ]);
  });

  it("say nothing of stopped work in the first minutes after a long stop", async (t) => {
    const instance = await withItem(t);

    instance.database.exec("update scheduled_runs set last_run_at = last_run_at - ?", 5 * DAY_MS);
    assert.deepEqual(await noticesOf(instance), []);
  });

  it("say that no job runs although the schedule does, and not while one runs", async (t) => {
    const instance = await withItem(t);
    const now = Date.now();
    const later = now + 20 * MINUTE_MS;
    const job = (kind: string, state: string, claimed: string) => {
      instance.database.script(
        `insert into jobs (kind, item_id, state, attempts, stale_requeues, next_attempt_at, claim_expires) select '${kind}', id, '${state}', 0, 0, ${String(now)}, ${claimed} from items`,
      );
    };

    job("digest", "queued", "null");
    instance.database.exec("update scheduled_runs set last_run_at = ?", later);
    assert.deepEqual(await noticesAt(instance, later), [{ notice: "work-stopped", since: null }]);
    job("related_pick", "running", String(later + HOUR_MS));
    assert.deepEqual(await noticesAt(instance, later), []);
  });

  it("name each key that cannot be opened, and say when Auto pays meanwhile", async (t) => {
    const { instance } = await checkedByX(t);

    const copy = await Instance.start({
      snapshot: await snapshotDatabase(instance.databaseFile),
      secretKey: "1".repeat(64),
    });

    t.onTestFinished(() => copy.close());
    await copy.setUp();

    const keys = (await noticesOf(copy)).filter(({ notice }) => notice === "key");

    assert.deepEqual(keys, [{ notice: "key", key: "x-api", paid: false }]);

    const saved = await copy.send("POST", "/api/v1/items", { url: xAddressOf(GONE) });

    assert.equal(saved.status, 201, saved.body);
    await jobLoopIdle(copy);

    const answer = await copy.read("GET", "/api/waiting-links", WaitingLinksSchema);

    assert.deepEqual(answer.services, [
      { service: "x-api", cause: "api-key-unopened", waiting: 1 },
    ]);
    assert.deepEqual(
      answer.notices.filter(({ notice }) => notice === "key"),
      [],
    );
    assert.match(
      String(textOf({ notice: "key", key: "grok-bot", paid: true })),
      /through the paid X API\.$/u,
    );
  });

  it("do not call work stopped while a job waits for another one of its Item", async (t) => {
    const instance = await withItem(t);
    const now = Date.now();
    const later = now + HOUR_MS;

    instance.database.script(
      `insert into jobs (kind, item_id, address, state, attempts, stale_requeues, next_attempt_at) select 'digest', id, null, 'queued', 0, 0, ${String(now)} from items union all select 'fetch', id, 'https://a.test/', 'queued', 0, 0, ${String(later + HOUR_MS)} from items`,
    );
    instance.database.exec("update scheduled_runs set last_run_at = ?", later);
    assert.deepEqual(await noticesAt(instance, later), []);
  });

  it("say after three failures in a row that sorting fails, until a success or a dismissal", async (t) => {
    const instance = await withItem(t, { fakeAiAddress: NO_AI_ADDRESS });
    const ended = (state: string, refusal: string | null, kind = "tidy") => {
      instance.database.exec(
        "insert into ai_tasks (kind, inputs, input_revision, executor, deadline, state, refusal, purpose) values (?, '{}', 0, 'provider', 0, ?, ?, 'work')",
        kind,
        state,
        refusal,
      );
    };
    const failed = (times: number) => {
      for (let time = 0; time < times; time += 1) ended("failed", "no-json");
    };
    const sorting = async () =>
      (await noticesOf(instance)).filter(
        ({ notice }) => notice === "tidy" || notice === "related_pick",
      );

    for (let time = 0; time < 3; time += 1) ended("failed", "no-json", "related_pick");
    failed(3);
    assert.deepEqual(await sorting(), []);
    instance.database.exec(
      "insert into ai_tasks (kind, inputs, input_revision, executor, deadline, state, purpose) select 'digest', '{}', 0, 'provider', 0, 'done', 'work' from json_each('[' || replace(hex(zeroblob(1500)), '00', '0,') || '0]'), (select 1 union all select 2)",
    );
    await saveProvider(instance);
    assert.partialDeepStrictEqual(await sorting(), [
      { notice: "tidy" },
      { notice: "related_pick" },
    ]);
    await dismiss(instance, (await sorting())[0]);
    assert.partialDeepStrictEqual(await sorting(), [{ notice: "related_pick" }]);
    await dismiss(instance, (await sorting())[0]);
    assert.deepEqual(await sorting(), []);
    ended("done", null);
    failed(2);
    ended("failed", "stale");
    ended("failed", null);
    assert.deepEqual(await sorting(), []);
    failed(1);
    assert.equal((await sorting()).length, 1);
    ended("done", null);
    assert.deepEqual(await sorting(), []);
  });

  it("say that the Daily check failed only while its token is saved", async (t) => {
    const { instance } = await checkedByX(t);

    instance.database.exec(
      "insert into x_checks (id, trigger, job_name, run, state, reason, started_at, touched_at, ended_at, slice, ids, looked, removed, refreshed, attempts, reserved_micros) select 1, 'schedule', 'n', 'r', 'failed', 'timed-out', 1, 1, 1, 'all', 0, 0, 0, 0, 0, 0",
    );
    assert.equal((await noticesOf(instance))[0]?.notice, "x-check");
    assert.equal((await instance.send("DELETE", "/api/settings/x-api")).status, 200);
    assert.deepEqual(await noticesOf(instance), []);
  });

  it("say that bookmarks were not synced for two days, once for each last sync", async (t) => {
    const instance = await withItem(t);
    const syncedAt = Date.now() - 3 * DAY_MS;
    const synced = (at: number) => {
      instance.database.script(
        `delete from bookmark_window; insert into bookmark_window (id, pages, updated_at) values (1, '1', ${String(at)})`,
      );
    };

    synced(syncedAt);

    const [shown] = await noticesOf(instance);

    assert.deepEqual(shown, { notice: "bookmarks", at: syncedAt });
    await dismiss(instance, shown);
    assert.deepEqual(await noticesOf(instance), []);
    synced(syncedAt + HOUR_MS);
    assert.deepEqual(await noticesOf(instance), [{ notice: "bookmarks", at: syncedAt + HOUR_MS }]);
    synced(Date.now());
    assert.deepEqual(await noticesOf(instance), []);
  });

  it("say how many posts the Daily check removed until the owner dismisses it", async (t) => {
    const { instance } = await checkedByX(t, { removed: [GONE, ALSO_GONE] });
    const now = Date.now();
    const tickAt = (at: number) =>
      atClock(
        () => at,
        () => instance.tick(),
      );
    const removed = async () =>
      (await noticesOf(instance)).filter(({ notice }) => notice === "x-removed");

    await savedPost(instance, GONE);
    await savedPost(instance, ALSO_GONE);
    await tickAt(now);
    assert.deepEqual(await removed(), []);
    await tickAt(now + MINUTE_MS);

    const [shown] = await removed();

    assert.equal(textOf(shown), "The daily check removed 2 posts that X no longer shows.");
    await dismiss(instance, shown);
    assert.deepEqual(await removed(), []);
  });

  it("name a sign-in elsewhere, a new passkey and a new token, and not the owner's own session", async (t) => {
    const instance = await withItem(t);

    await dismiss(instance, await accessOf(instance));
    assert.equal(await accessOf(instance), undefined);
    await ownerSessionCookie(instance.core);
    await createAgentToken(instance, "Helper");

    const shown = await accessOf(instance);

    assert.partialDeepStrictEqual(shown, { signIns: 1, passkeys: [], tokens: ["Helper"] });
    assert.match(
      String(textOf(shown)),
      /: 1 sign-in and the agent token “Helper”, the latest today\. /u,
    );
    await dismiss(instance, shown);
    assert.equal(await accessOf(instance), undefined);
  });

  it("forget new access after a week", async (t) => {
    const instance = await withItem(t);

    await ownerSessionCookie(instance.core);

    const later = Date.now() + 7 * DAY_MS + MINUTE_MS;

    assert.notEqual(await accessOf(instance), undefined);
    assert.equal(
      await atClock(
        () => later,
        () => accessOf(instance),
      ),
      undefined,
    );
  });

  it("offer the daily copy once a library is a week old, and never again after a dismissal", async (t) => {
    const instance = await withItem(t);
    const olderBy = (days: number) => {
      instance.database.exec("update items set saved_at = saved_at - ?", days * DAY_MS);
    };

    olderBy(6);
    assert.deepEqual(await noticesOf(instance), []);
    olderBy(2);

    const [shown] = await noticesOf(instance);

    assert.equal(shown?.notice, "no-copy");
    await dismiss(instance, shown);
    olderBy(100);
    assert.deepEqual(await noticesOf(instance), []);
  });

  it("name an Item whose text file is gone, until the text is there again", async (t) => {
    const instance = await started(t);
    const { longTexts } = await savedLibrary(instance, { inlineText: 1, fileText: 2 });
    const [id = 0] = longTexts.keys();
    const checkedAfter = (days: number) => {
      const now = Date.now() + days * DAY_MS;

      return atClock(
        () => now,
        async () => {
          await instance.tick();

          return (await noticesOf(instance)).filter(({ notice }) => notice === "text-lost");
        },
      );
    };

    assert.deepEqual(await checkedAfter(0), []);

    const [bytes, title] = [
      await bytesOfKey(instance, postTextKey(id)),
      (await instance.detail(id)).title,
    ];

    await instance.core.files.delete([postTextKey(id)]);
    assert.deepEqual(await checkedAfter(0), []);
    instance.database.exec(
      "insert into restores (state, part_manifest, bytes, parts, created_at, updated_at) values ('uploading', '{}', 1, 1, 1, 1)",
    );
    instance.database.exec("update restores set state = 'running', phase = 'check'");
    assert.deepEqual(await checkedAfter(2), []);
    instance.database.exec("delete from restores");
    assert.deepEqual(await checkedAfter(3), [{ notice: "text-lost", id, title }]);
    await instance.core.files.put(postTextKey(id), bytes);
    assert.deepEqual(await checkedAfter(5), []);
  });
});

describe("the notices of the Daily copy", () => {
  it("say that only some of its settings are there", async (t) => {
    const instance = await Instance.start({
      variables: { THREADSIFT_BACKUP_ENDPOINT: "https://s3.invalid" },
    });

    t.onTestFinished(() => instance.close());
    await instance.setUp();
    assert.deepEqual(await noticesOf(instance), [{ notice: "daily-copy", trouble: "half-set-up" }]);
  });

  it("say that the bucket refuses the copy, until one is stored", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);

    bucket.instead = () => new Response(null, { status: 403 });
    await copiedAfter(instance);
    assert.deepEqual(await noticesOf(instance), [{ notice: "daily-copy", trouble: "refused" }]);
    bucket.instead = () => null;
    await copiedAfter(instance, DAY_MS + HOUR_MS);
    assert.deepEqual(await noticesOf(instance), []);
  });

  it("say that a good copy is gone from the bucket, and make a new one", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);

    await copiedAfter(instance);
    assert.equal(bucket.objects.size, 1);
    await tickAfter(instance, 2 * HOUR_MS);
    assert.deepEqual(await noticesOf(instance), []);
    bucket.objects.clear();
    await copiedAfter(instance, 2 * HOUR_MS);
    await copiedAfter(instance, MINUTE_MS);
    assert.equal(bucket.objects.size, 1);
    assert.equal(copiesIn(instance).length, 2);

    const [shown] = await noticesOf(instance);

    assert.equal(shown?.notice, "copy-gone");
    await dismiss(instance, shown);
    assert.deepEqual(await noticesOf(instance), []);
  });

  it("go on calling the copy late while the next one is being sent", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);

    await copiedAfter(instance);

    const held = heldOnce(bucket, "PUT");

    await tickAfter(instance, 3 * DAY_MS);
    await held.reached;
    assert.deepEqual(await noticesOf(instance), [{ notice: "daily-copy", trouble: "overdue" }]);
    held.release();
    await jobLoopIdle(instance);
    assert.deepEqual(await noticesOf(instance), []);
  });

  it("do not call the copy late after a Restore, while a fresh copy of the old library is there", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);

    await copiedAfter(instance);
    await copiedAfter(instance, 5 * DAY_MS);
    instance.database.exec("update exports set copy_layout = ''");
    assert.deepEqual(await noticesOf(instance), []);
  });

  it("keep a copy that the bucket cannot show at the moment", async (t) => {
    const bucket = await fakeBucket(t);
    const instance = await libraryCopyingTo(t, bucket);

    await copiedAfter(instance);
    bucket.instead = () => new Response(null, { status: 500 });
    await tickAfter(instance, 2 * HOUR_MS);
    assert.deepEqual(copiesIn(instance), ["expired good"]);
    assert.deepEqual(await noticesOf(instance), []);
  });
});

it("a dismissal leaves a later notice of its kind", async (t) => {
  const instance = await withItem(t);
  const early: DismissNotice = { notice: "access", at: Date.now() - HOUR_MS };

  await ownerSessionCookie(instance.core);
  assert.equal(
    (await instance.send("POST", "/api/library-notices/dismiss", { ...early })).status,
    204,
  );
  assert.equal((await accessOf(instance))?.notice, "access");
});

it("a dismissal of an older tab brings nothing back", async (t) => {
  const instance = await withItem(t);
  const dismissedUntil = async (at: number) => {
    await dismiss(instance, { notice: "access", at, signIns: 1, passkeys: [], tokens: [] });
  };

  await dismissedUntil(Date.now() + MINUTE_MS);
  await dismissedUntil(1);
  assert.equal(await accessOf(instance), undefined);
});
