import assert from "node:assert/strict";

import { is } from "drizzle-orm";
import { SQLiteInsertBase } from "drizzle-orm/sqlite-core";
import { afterAll, beforeAll, describe, it, vi } from "vitest";
import { z } from "zod";

import { Instance, SECRET_KEY } from "./instance.ts";
import { fetchJobsOf } from "./short-link-fixtures.ts";
import { xAddressOf } from "./x-intake-fixtures.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { DIGEST, xClient } from "./x-thread-client.ts";
import { reply, thread, withQuote } from "./x-thread-fixtures.ts";
import { itemRows } from "./x-withdraw-fixtures.ts";
import { marked } from "./x-withdraw-item.ts";

const OWN = "The own words of the post.";
const QUOTED = "The quoted words of carol.";

const Mark = z.object({
  exact: z.string(),
  prefix: z.string(),
  suffix: z.string(),
  status: z.string(),
});

type Query = Parameters<Instance["core"]["db"]["batch"]>[0][number];

const statementOf = (query: Query) => (is(query, SQLiteInsertBase) ? query.toSQL().sql : "");

describe("a quoted post that a newer version of the post left out", () => {
  let instance: Instance;
  let next = 1_000_000_000_000_040_000n;

  beforeAll(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
  });

  afterAll(() => instance.close());

  const leftOut = async (
    words: ReadonlyArray<string>,
    answer: "none" | "kept" | "left" = "none",
  ) => {
    next += 100n;

    const [id, quoted] = [String(next), String(next - 1n)];
    const answered = String(next + 1n);
    const replies = answer === "none" ? [] : [reply(next + 1n, id)];
    const value = thread(replies, { id, text: OWN });
    const digest = { ...DIGEST, keptComments: answer === "kept" ? [answered] : [] };
    const paste = { url: xAddressOf(id), content: JSON.stringify(value) };
    const { saved } = xClient(instance);
    const { id: itemId } = await saved({
      ...paste,
      content: JSON.stringify(withQuote(value, quoted, QUOTED)),
      digest,
    });

    await instance.settledItem(itemId);

    const text = (await instance.detail(itemId)).postText ?? "";

    for (const exact of words) await marked(instance, itemId, text, exact);

    await saved(paste);
    await instance.settledItem(itemId);
    assert.equal((await instance.detail(itemId)).postText, OWN);

    const digestedAgain = async () => {
      await saved({ ...paste, digest });
      await instance.settledItem(itemId);
    };

    return { itemId, quoted, answered, digestedAgain, paste, value };
  };

  const marks = (itemId: number) =>
    instance.database.rows(
      Mark,
      "select exact, prefix, suffix, status from highlights where item_id = ? order by id",
      itemId,
    );

  const counts = (itemId: number) =>
    ["digests", "digest_x_posts"].map((table) =>
      instance.database.rowCount(table, "item_id = ?", itemId),
    );

  const reported = (id: string, action: "delete" | "rehydrate") =>
    appliedUnderLease(instance, [{ id, action }], Date.now());

  it.each([
    { digest: "the Digest that read it", again: false, left: [0, 0] },
    { digest: "a newer Digest, which stays", again: true, left: [1, 0] },
  ])(
    "loses its Highlight and its words beside the others when X reports it gone, with $digest",
    async ({ again, left }) => {
      const words = ["own words", "quoted words"];
      const item = await leftOut(words);
      const beside = await leftOut(words);

      if (again) for (const { digestedAgain } of [item, beside]) await digestedAgain();

      instance.database.exec(
        "update highlights set suffix = ? where exact = 'own words'",
        ` of the post. ${QUOTED}`,
      );
      assert.deepEqual(counts(item.itemId), [1, 1]);
      assert.equal(marks(item.itemId).length, 2);

      const untouched = itemRows(instance, beside.itemId);

      assert.deepEqual(await reported(item.quoted, "delete"), {
        kind: "applied",
        removed: 1,
        refreshed: 0,
      });
      assert.deepEqual(marks(item.itemId), [
        { exact: "own words", prefix: "The ", suffix: " of the post.", status: "attached" },
      ]);
      assert.deepEqual(counts(item.itemId), left);
      assert.equal((await instance.detail(item.itemId)).postText, OWN);
      assert.deepEqual(itemRows(instance, beside.itemId), untouched);
    },
  );

  it("loses its Highlight when X reports it gone together with a Kept comment of the newer Digest", async () => {
    const { itemId, quoted, answered, digestedAgain } = await leftOut(["quoted words"], "kept");

    await digestedAgain();
    assert.deepEqual(counts(itemId), [1, 1]);

    const deleted = [quoted, answered].map((id) => ({ id, action: "delete" as const }));

    assert.deepEqual(await appliedUnderLease(instance, deleted, Date.now()), {
      kind: "applied",
      removed: 2,
      refreshed: 0,
    });
    assert.deepEqual(marks(itemId), []);
    assert.equal(instance.database.rowCount("thread_comments", "id = ?", answered), 0);
  });

  it("still withdraws the lost Highlight after a Kept comment cost the Item its Digest", async () => {
    const { itemId, quoted, answered, digestedAgain } = await leftOut(["quoted words"], "kept");
    await digestedAgain();
    await reported(answered, "delete");
    assert.deepEqual(counts(itemId), [0, 1]);
    assert.equal(marks(itemId).length, 1);
    await reported(quoted, "delete");
    assert.deepEqual(marks(itemId), []);
    assert.deepEqual(counts(itemId), [0, 0]);
  });

  it("remembers a post left out while only a Highlight holds its words", async () => {
    next += 100n;
    const id = String(next);
    const quoted = String(next - 1n);
    const { saved } = xClient(instance);
    const value = thread([], { id, text: OWN });
    const url = xAddressOf(id);
    const { id: itemId } = await saved({
      url,
      content: JSON.stringify(withQuote(value, quoted, QUOTED)),
    });
    await instance.settledItem(itemId);
    await marked(instance, itemId, (await instance.detail(itemId)).postText ?? "", "quoted words");
    assert.deepEqual(counts(itemId), [0, 0]);
    await saved({ url, content: JSON.stringify(value) });
    await instance.settledItem(itemId);
    assert.deepEqual(counts(itemId), [0, 1]);
    assert.equal(marks(itemId)[0]?.status, "gone");
    await reported(quoted, "delete");
    assert.deepEqual(marks(itemId), []);
  });

  it("removes visible and left-out posts together and keeps other left-out ids", async () => {
    const { itemId, quoted, paste, value } = await leftOut(["quoted words"]);
    const visible = String(next - 2n);
    const other = String(next - 3n);
    await xClient(instance).saved({
      ...paste,
      content: JSON.stringify(withQuote(value, visible, "Visible words.")),
    });
    await instance.settledItem(itemId);
    await marked(instance, itemId, (await instance.detail(itemId)).postText ?? "", "Visible words");
    for (const id of [visible, other]) {
      instance.database.exec("insert into digest_x_posts (item_id, id) values (?, ?)", itemId, id);
    }
    const deleted = [visible, quoted].map((id) => ({ id, action: "delete" as const }));
    assert.deepEqual(await appliedUnderLease(instance, deleted, Date.now()), {
      kind: "applied",
      removed: 2,
      refreshed: 0,
    });
    assert.deepEqual(marks(itemId), []);
    assert.deepEqual(
      instance.database.rows(
        z.object({ id: z.string() }),
        "select id from digest_x_posts where item_id = ?",
        itemId,
      ),
      [{ id: other }],
    );
  });

  it("counts once when it is stored as a reply too", async () => {
    const { itemId, quoted, answered, digestedAgain } = await leftOut(["quoted words"], "left");

    await digestedAgain();
    instance.database.exec("update thread_comments set id = ? where id = ?", quoted, answered);
    assert.deepEqual(await reported(quoted, "delete"), {
      kind: "applied",
      removed: 1,
      refreshed: 0,
    });
    assert.deepEqual(marks(itemId), []);
    assert.equal(instance.database.rowCount("thread_comments", "id = ?", quoted), 0);
  });

  it("is no longer looked for after a newer Digest when no Highlight can hold its words", async () => {
    const { itemId, digestedAgain } = await leftOut([]);

    assert.deepEqual(counts(itemId), [1, 1]);
    await digestedAgain();
    assert.deepEqual(counts(itemId), [1, 0]);
  });

  it.each([
    { digest: "the Digest that read it", again: false, refreshed: 1 },
    { digest: "a newer Digest", again: true, refreshed: 0 },
  ])(
    "opens $refreshed new reads of the Item when X reports an edit of it, with $digest",
    async ({ again, refreshed }) => {
      const { itemId, quoted, digestedAgain } = await leftOut(["own words"]);

      if (again) await digestedAgain();

      const opened = fetchJobsOf(instance, itemId).length;

      assert.deepEqual(await reported(quoted, "rehydrate"), {
        kind: "applied",
        removed: 0,
        refreshed,
      });
      assert.equal(fetchJobsOf(instance, itemId).length, opened + refreshed);
      assert.equal(marks(itemId).length, 1);
    },
  );

  it("opens no read for an edit when a newer Digest lands before the read is opened", async () => {
    const { itemId, quoted } = await leftOut([]);
    const opened = fetchJobsOf(instance, itemId).length;
    const { db } = instance.core;
    const batch = db.batch.bind(db);
    let digested = false;

    vi.spyOn(db, "batch").mockImplementation((...args: Parameters<typeof batch>) => {
      if (args[0].some((query) => statementOf(query).startsWith('insert into "jobs"'))) {
        digested = true;
        instance.database.exec(
          "update digests set generation = (select generation from items where id = item_id) where item_id = ?",
          itemId,
        );
      }

      return batch(...args);
    });

    const result = await reported(quoted, "rehydrate");

    assert.ok(digested);
    assert.deepEqual(result, { kind: "applied", removed: 0, refreshed: 0 });
    assert.equal(fetchJobsOf(instance, itemId).length, opened);
  });
});
