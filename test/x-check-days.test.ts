import assert from "node:assert/strict";

import { it } from "vitest";

import { WaitingLinksSchema } from "../src/core/contract/waiting-contract.ts";
import { snowflakeBefore } from "../src/features/x/core/x-check-ids.ts";
import type { Instance } from "./instance.ts";
import { overDays } from "./x-check-days-fixtures.ts";
import type { XOverDays } from "./x-check-days-fixtures.ts";
import { savedPost } from "./x-check-fixtures.ts";

const FIRST = 1_000_000_000_000_000_800n;

const post = (place: number) => String(FIRST + BigInt(place));

const TWO_POSTS = 402_000;

const ONE_USD = 1_000_000;

const sizes = (lists: ReadonlyArray<ReadonlyArray<string>>) => lists.map(({ length }) => length);

async function savePosts(instance: Instance, ...places: ReadonlyArray<number>) {
  const ids: Array<number> = [];

  for (const place of places) ids.push(await savedPost(instance, post(place)));

  return ids;
}

const saysFailed = async (instance: Instance) =>
  (await instance.read("GET", "/api/waiting-links", WaitingLinksSchema)).notices.some(
    ({ notice }) => notice === "x-check",
  );

it("the Daily check goes on each day after the posts that the limit paid for, and starts again only at the end", async (t) => {
  const { instance, x, day, limit, spent } = await overDays(t);
  const [, , third, fourth] = await savePosts(instance, 1, 2, 3, 4, 5);

  await limit(TWO_POSTS);
  assert.deepEqual(await day(0), [[post(1), post(2)]]);

  x.gone.add(post(4));
  assert.equal((await instance.send("DELETE", `/api/v1/items/${String(third)}`)).status, 204);
  await savePosts(instance, 0, 6);
  assert.deepEqual(await day(1), [[post(4), post(5)]]);
  assert.equal((await instance.detail(Number(fourth))).postText, null);
  assert.deepEqual(await day(2), [[post(6)]]);
  assert.deepEqual(await day(3), [[post(0), post(1)]]);
  assert.deepEqual([spent(0), spent(1), spent(3)], [TWO_POSTS, TWO_POSTS, TWO_POSTS]);
  assert.equal(await saysFailed(instance), false);
});

it("the Daily check goes on after the list that X really has, when a later try takes over its job", async (t) => {
  const { instance, x, day, tick, limit, check } = await overDays(t);

  await savePosts(instance, 1, 2, 3, 4);
  await limit(TWO_POSTS);
  await tick(0, 1);
  x.instead = (call) =>
    call.startsWith("GET /2/compliance/jobs/") ? new Response(null, { status: 401 }) : null;
  await tick(0, 2);
  assert.equal(check()?.reason, "api-refused");
  x.instead = null;
  await limit(1_000_000);
  await tick(0, 70);
  x.finish();
  await tick(0, 71);
  assert.deepEqual([check()?.state, x.lists], ["done", [[post(1), post(2)]]]);
  assert.deepEqual(await day(1), [[post(3), post(4)]]);
});

it("a Daily check that died before its job began keeps its part", async (t) => {
  const { instance, x, day, tick, limit, die } = await overDays(t);

  await savePosts(instance, 1, 2, 3, 4);
  await limit(TWO_POSTS);
  await day(0);
  x.instead = (call) => {
    if (call === "POST /2/compliance/jobs") die();

    return null;
  };
  await tick(1, 1);
  x.instead = null;
  assert.deepEqual(await day(1), []);
  assert.deepEqual(await day(2), [[post(3), post(4)]]);
});

it("a post saved before the list is sent again waits one day, and every post is checked the day after", async (t) => {
  const { instance, x, day, tick, die } = await overDays(t);

  await savePosts(instance, 1, 2);
  x.instead = (call) => {
    if (call !== "PUT /upload") return null;

    die();

    return new Response(null, { status: 500 });
  };
  await tick(0, 1);
  x.instead = null;
  await savePosts(instance, 3);
  assert.deepEqual(await day(0), [[post(1), post(2)]]);
  assert.deepEqual(await day(1), [[post(3)]]);
  assert.deepEqual(await day(2), [[post(1), post(2), post(3)]]);
});

it.for([
  ["the older posts alone are too many", 1_003_000, 450, 200, [603, 403], 247],
  ["only the newer posts are too many", 603_000, 3, 300, [203, 3], 203],
] as const)(
  "a Daily check that X made split by age waits for the next day, without a failure, when %s",
  async ([, limitMicros, old, recent, sent, nextDay], t) => {
    const { instance, x, day, timeOf, tick, limit, addReplies, check } = await overDays(t);
    const item = await savedPost(instance, post(0));

    addReplies(item, FIRST + 1n, old - 1);

    const newer = addReplies(item, BigInt(snowflakeBefore(timeOf(-2, 0))), recent);

    await limit(limitMicros);
    x.balanceUsd = 50;
    x.ends = "failed";
    await tick(0, 1);
    x.finish();
    await tick(0, 2);
    assert.equal(check()?.reason, "job-failed");

    x.ends = "complete";
    await tick(0, 70);
    x.finish();
    for (const minute of [71, 72, 140, 800]) await tick(0, minute);

    assert.deepEqual([check()?.state, sizes(x.lists)], ["done", sent]);
    assert.equal(await saysFailed(instance), false);

    const [next] = await day(1);

    assert.deepEqual(
      [next?.length, next?.[0]],
      [nextDay, old > sent[1] ? post(sent[1]) : newer[0]],
    );
  },
);

it.for([
  [
    "X refuses to say how the job stands",
    (x: XOverDays) => {
      x.instead = (call) =>
        call.startsWith("GET /2/compliance/jobs/") ? new Response(null, { status: 401 }) : null;
    },
  ],
  [
    "the answer to the list is lost and X does not cancel the job",
    (x: XOverDays) => {
      x.keepsAnswerOfUpload = true;
      x.cancels = false;
    },
  ],
  [
    "X names a state of the job that is not known here",
    (x: XOverDays) => {
      x.instead = (call) =>
        call.startsWith("GET /2/compliance/jobs/")
          ? Response.json({ data: { id: "1", status: "queued" } })
          : null;
    },
  ],
] as const)(
  "X bills no more than the limit, and the Daily check counts it, when %s and the job runs on",
  async ([, fail], t) => {
    const { instance, x, day, tick, limit, addReplies, check, spent } = await overDays(t);

    addReplies(await savedPost(instance, post(0)), FIRST + 1n, 999);
    await limit(ONE_USD);
    x.balanceUsd = 50;
    x.bills = true;
    fail(x);
    await tick(0, 1);
    await tick(0, 2);
    assert.equal(check()?.state, "failed");

    x.instead = null;
    x.keepsAnswerOfUpload = false;
    await tick(0, 70);
    x.finish();
    for (const minute of [71, 140, 800]) await tick(0, minute);

    assert.deepEqual(sizes(x.lists), [600]);
    assert.ok(x.billedMicros <= spent(0), `${String(x.billedMicros)} billed`);
    assert.equal(spent(0), ONE_USD);
    x.cancels = true;
    assert.deepEqual(sizes(await day(1)), [600]);
    assert.deepEqual(sizes(await day(2)), [400]);
  },
);

it("counts the whole part when X neither ends nor cancels a job in time", async (t) => {
  const { instance, x, tick, limit, check, spent } = await overDays(t);

  await savePosts(instance, 1, 2, 3);
  await limit(TWO_POSTS);
  x.balanceUsd = 50;
  x.cancels = false;
  await tick(0, 1);
  await tick(1, 1000);
  assert.deepEqual([check()?.reason, spent(0)], ["timed-out", TWO_POSTS]);
});

it("the Daily check takes the first part when every post after the last one is gone", async (t) => {
  const { instance, day, limit } = await overDays(t);
  const [, , third] = await savePosts(instance, 1, 2, 3);

  await limit(TWO_POSTS);
  await day(0);
  assert.equal((await instance.send("DELETE", `/api/v1/items/${String(third)}`)).status, 204);
  assert.deepEqual(await day(1), [[post(1), post(2)]]);
});
