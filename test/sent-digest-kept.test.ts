import assert from "node:assert/strict";

import { afterAll, afterEach, beforeAll, describe, it, vi } from "vitest";
import type { TestContext } from "vitest";

import { xPostGone } from "../src/core/contract/x-read-note.ts";
import type { JobWrites } from "../src/core/jobs/job-outcome.ts";
import { enqueueItemJobs } from "../src/core/jobs/job-rows.ts";
import type { Database } from "../src/core/kernel/database.ts";
import { commit, written } from "../src/core/library-hold/change.ts";
import { unfinishedItems } from "../src/features/backup/core/export-pages.ts";
import { settledFetch } from "../src/features/item/core/fetch-content.ts";
import {
  gaveUpFetch,
  rateLimitedFetch,
  unavailableFetch,
  unconfirmedFetch,
} from "../src/features/item/core/fetch-result.ts";
import type { Concluded } from "../src/features/source/core/details.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { fetchJob } from "./fetch-job-fixture.ts";
import { Instance } from "./instance.ts";
import { jobLoopIdle, paste, until } from "./library-fixtures.ts";
import { outsideServer } from "./outside-server.ts";
import { keepPassage } from "./passage-fixtures.ts";
import { redditAddressOf } from "./reddit-fixtures.ts";
import { fresh, restoredVersion } from "./restore-generation-fixtures.ts";
import { DIGEST, supplyDigest } from "./supplied-digest-fixtures.ts";
import { checkedByX } from "./x-check-fixtures.ts";
import { insertedXItem } from "./x-intake-fixtures.ts";

const OLD = "The Digest from before";

const PAGE = JSON.stringify({ markdown: "What the browser saw.", title: "Seen" });

let instance: Instance;
let made = 0;

const address = (itemId: number) => `https://example.org/kept/${String(itemId)}`;

function bareItem(): number {
  made += 1;
  instance.database.exec(
    "insert into items (source, kind, normalized_url, original_url, saved_at) values ('other', 'link', ?1, ?1, 1)",
    `https://example.org/bare/${String(made)}`,
  );

  return instance.database.count("select max(id) as n from items");
}

const storedItem = () => paste(instance, `stored-${String((made += 1))}`, { title: OLD });

function pageWaits(itemId: number): void {
  instance.database.exec(
    "insert into pending_pages (item_id, address, page) select id, original_url, ? from items where id = ?",
    PAGE,
    itemId,
  );
}

const waitingDigests = (itemId: number) =>
  instance.database.rowCount("supplied_digests", "item_id = ?", itemId);

async function ended(itemId: number, writes: JobWrites) {
  const { db } = instance.core;

  assert.ok((await commit(db, { ended: written(writes) })) !== null);
  await enqueueItemJobs(instance.core, itemId);
  await jobLoopIdle(instance);
}

async function readEnds(itemId: number, concluded: Readonly<Concluded>) {
  const { writes } = await settledFetch(
    instance.core,
    fetchJob(instance, itemId, address(itemId)),
    concluded,
    AbortSignal.timeout(5000),
    null,
  );

  await ended(itemId, writes);
}

const article: Concluded = {
  status: "ok",
  found: {
    title: "A good page",
    author: null,
    community: null,
    content: {
      kind: "article",
      postText: "The words of the page. ".repeat(40),
      postedAt: null,
      images: [],
      url: "https://example.org/kept",
    },
  },
};

const by =
  (change: (db: Database, itemId: number) => JobWrites) =>
  (itemId: number): Promise<void> =>
    ended(itemId, change(instance.core.db, itemId));

const readAs = (concluded: Readonly<Concluded>) => (itemId: number) => readEnds(itemId, concluded);

const FAILURES = {
  "died three times": by((db, itemId) => gaveUpFetch(db, itemId, null)),
  "stayed rate limited": by(rateLimitedFetch),
  "got no answer in time": readAs({ status: "timeout" }),
  "got an error page": readAs({ status: "status" }),
  "was paid for and lost": readAs({ status: "not-requested", note: "api-not-repeated" }),
  "could not be confirmed with X": by((db, itemId) =>
    unconfirmedFetch(db, itemId, "x-unconfirmed"),
  ),
};

beforeAll(async () => {
  instance = await Instance.start();
  await instance.setUp();
});

afterEach(() => {
  vi.restoreAllMocks();
});

afterAll(() => instance.close());

describe.each(Object.entries(FAILURES))("when a read %s", (_name, fails) => {
  it("the sent Digest waits, and is used once a later read brings text", async () => {
    const itemId = bareItem();

    await supplyDigest(instance, itemId, DIGEST);
    await fails(itemId);
    assert.equal(waitingDigests(itemId), 1);
    assert.equal(instance.database.rowCount("digests", "item_id = ?", itemId), 0);

    await readEnds(itemId, article);

    assert.equal((await instance.detail(itemId)).digestTitle, DIGEST.title);
    assert.equal(waitingDigests(itemId), 0);
  });

  it("the sent Digest is used at once on an Item with text, which stays ready and unchanged", async () => {
    const itemId = await storedItem();
    const before = await instance.detail(itemId);

    await keepPassage(instance, itemId, "tear a page");

    const { highlights } = await instance.detail(itemId);

    await supplyDigest(instance, itemId, DIGEST);
    await fails(itemId);

    const after = await instance.detail(itemId);

    assert.deepEqual(
      [after.digestTitle, after.status, after.postText],
      [DIGEST.title, "ready", before.postText],
    );
    assert.deepEqual(after.highlights.items, highlights.items);
    assert.equal(instance.database.rowCount("ai_tasks"), 0);
  });
});

it.each([
  ["gave-up", FAILURES["died three times"]],
  ["rate-limited", FAILURES["stayed rate limited"]],
] as const)(
  "an Item with text says %s, offers Try again and is not failed",
  async (cause, fails) => {
    const itemId = await storedItem();

    await fails(itemId);

    const { status, fetch, retry, digestTitle } = await instance.detail(itemId);

    assert.deepEqual([status, fetch, retry, digestTitle], ["ready", cause, "paste", OLD]);
  },
);

it("an Item with text and an unread page from the browser still waits for that page", async () => {
  const itemId = await storedItem();

  pageWaits(itemId);
  await supplyDigest(instance, itemId, DIGEST);
  await FAILURES["died three times"](itemId);

  const { status, digestTitle } = await instance.detail(itemId);

  assert.deepEqual([status, digestTitle, waitingDigests(itemId)], ["failed", OLD, 1]);
});

it("a page from the browser without usable text does not bring its Digest to the older text", async () => {
  const itemId = await storedItem();

  pageWaits(itemId);
  await supplyDigest(instance, itemId, DIGEST);
  await readEnds(itemId, { status: "unreadable" });

  assert.deepEqual([(await instance.detail(itemId)).digestTitle, waitingDigests(itemId)], [OLD, 0]);
});

it.each([
  ["X says that the post is gone", readAs(xPostGone("x-post-absent"))],
  ["X hides the post", readAs(xPostGone("x-post-hidden"))],
  ["the bot says that a post without stored text is unavailable", by(unavailableFetch)],
])("no Digest is left when %s", async (_name, fails) => {
  const itemId = bareItem();

  await supplyDigest(instance, itemId, DIGEST);
  await fails(itemId);
  assert.equal(waitingDigests(itemId), 0);
});

it("keeps the Digest sent with a Reddit link until the owner pastes the text, and not for another text", async () => {
  const reddit = await outsideServer(() =>
    Promise.resolve(Response.json({ title: "A thread", author_name: "ada", html: "" })),
  );

  vi.spyOn(instance.core.network, "get").mockImplementation(reddit.network.get);

  try {
    const url = redditAddressOf("kept");

    assert.equal(
      (await instance.send("POST", "/api/v1/items", { url, digest: DIGEST })).status,
      201,
    );

    const itemId = instance.database.count("select max(id) as n from items");
    const pastes = async (text: string) => {
      const { revision } = await instance.detail(itemId);
      const answer = await instance.send("PUT", `/api/items/${String(itemId)}/text`, {
        text,
        revision,
      });

      assert.equal(answer.status, 200, answer.body);
    };

    await instance.settledItem(itemId);
    assert.equal(waitingDigests(itemId), 1);

    await pastes("The words that the owner copied.");
    await until(
      "the sent Digest is used",
      () => instance.detail(itemId),
      ({ digestTitle }) => digestTitle === DIGEST.title,
    );

    const again = { ...DIGEST, title: "Sent for the pasted text" };

    assert.equal(
      (await instance.send("POST", "/api/v1/items", { url, digest: again })).status,
      200,
    );
    await until(
      "the Digest sent later is used",
      () => instance.detail(itemId),
      ({ digestTitle }) => digestTitle === again.title,
    );
    assert.equal(waitingDigests(itemId), 0);

    await supplyDigest(instance, itemId, DIGEST);
    await pastes("Other words.");
    await jobLoopIdle(instance);
    assert.deepEqual([(await instance.detail(itemId)).digest, waitingDigests(itemId)], [null, 0]);
  } finally {
    await reddit.stop();
  }
});

it("the check with X also asks about a post whose Digest still waits, and removes it with the post", async (t: TestContext) => {
  const [gone, shown] = ["1900000000000000500", "1900000000000000501"];
  const { instance: checked, sent } = await checkedByX(t, { removed: [gone] });
  const ids = [gone, shown].map((id) => insertedXItem(checked, id));

  checked.database.exec("update items set x_note = 'x-post-absent' where id = ?", ids[0] ?? 0);

  await Promise.all(ids.map((id) => supplyDigest(checked, id, DIGEST)));
  assert.equal((await checked.send("POST", "/api/settings/x-api/check")).status, 200);
  await until(
    "the check removed the Digest",
    () => checked.database.rowCount("supplied_digests"),
    (left) => left === 1,
  );

  assert.equal(checked.database.rowCount("supplied_digests", "item_id = ?", ids[1] ?? 0), 1);
  assert.ok(sent.some((call) => call.startsWith("GET /2/tweets")));
});

it("an Export and a Restore keep a waiting Digest, use it where there is text, and mark no Item with text as failed", async (t: TestContext) => {
  const [waits, interrupted] = [bareItem(), await storedItem()];

  await FAILURES["got an error page"](waits);
  await supplyDigest(instance, waits, DIGEST);
  await supplyDigest(instance, interrupted, DIGEST);
  instance.database.exec(
    "insert into jobs (kind, item_id, address, state, attempts, stale_requeues, next_attempt_at) select 'fetch', id, original_url, 'queued', 0, 0, ? from items where id = ?",
    Number.MAX_SAFE_INTEGER,
    interrupted,
  );

  assert.equal((await unfinishedItems(instance.core.db)).suppliedDigests, 1);

  const target = await fresh(t);

  await restoredVersion(target, await exportedZip(instance));
  await jobLoopIdle(target);

  const restored = await target.detail(interrupted);

  assert.deepEqual(
    [restored.status, restored.fetch, restored.retry, restored.digestTitle],
    ["ready", "gave-up", "paste", DIGEST.title],
  );
  assert.equal(target.database.rowCount("supplied_digests", "item_id = ?", waits), 1);
});
