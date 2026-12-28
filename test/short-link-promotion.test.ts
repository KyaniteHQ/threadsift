import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { ItemListResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { parseLink } from "../src/core/contract/links.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import {
  aliasRow,
  aliasesAt,
  failedUnder,
  firstResolved,
  pasteVia,
  redditPost,
} from "./short-link-fixtures.ts";
import { xLink } from "./token-budget-fixtures.ts";

describe("a short link is kept as an alias of the Item it made or reached, and a failed Item under the short link becomes the Item the link resolves to", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

  const failedAt = async (short: string) => {
    const saved = await failedUnder(instance, short);

    assert.ok(saved !== null && saved.created);

    return saved.item.id;
  };

  it("gives the failed Item the identity, kind and Source of the address the short link resolved to, writes the alias, and makes no second Item", async () => {
    const short = "https://t.co/promoteme";
    const target = xLink(901);
    const failed = await failedAt(short);
    const total = await instance.itemTotal();

    const saved = await firstResolved(instance, short, target);

    assert.ok(saved !== null && saved.item.id === failed && !saved.created);
    assert.equal(await instance.itemTotal(), total);

    const item = await instance.detail(failed);

    assert.equal(item.normalizedUrl, parseLink(target).normalizedUrl);
    assert.equal(item.source, "x");
    assert.equal(item.kind, parseLink(target).kind);
    assert.deepEqual(aliasesAt(instance, short), [aliasRow(short, target, failed)]);
  });

  it("finds an Item whose short link was never resolved when the list is asked for that link", async () => {
    const short = "https://t.co/neverresolved";
    const id = await failedAt(short);
    const { items } = await instance.read(
      "GET",
      `/api/items?url=${encodeURIComponent(short)}`,
      ItemListResponseSchema,
    );

    assert.deepEqual(
      items.map((item) => item.id),
      [id],
    );
  });

  it("reaches the aliased Item when the short link is pasted again", async () => {
    const short = "https://t.co/pastedagain";
    const aliased = await firstResolved(instance, short, xLink(907));

    assert.ok(aliased !== null);
    assert.deepEqual(
      aliasesAt(instance, short).map(({ item_id: id }) => id),
      [aliased.item.id],
    );

    const total = await instance.itemTotal();

    const { status, saved } = await pasteVia(instance, short);

    assert.equal(status, 200);
    assert.equal(saved.item.id, aliased.item.id);
    assert.equal(await instance.itemTotal(), total);
  });

  it.each(["refresh", "keep"] as const)(
    "stays with the Item it reached first when another %s Paste of it resolves elsewhere at the same time",
    async (existing) => {
      const short = `https://t.co/rival${existing}`;
      const target = xLink(existing === "keep" ? 911 : 912);
      const reached = await firstResolved(instance, short, target);

      assert.ok(reached !== null);

      const total = await instance.itemTotal();

      assert.equal(await firstResolved(instance, short, xLink(913), xLink(913), existing), null);
      assert.equal(await instance.itemTotal(), total);
      assert.deepEqual(aliasesAt(instance, short), [aliasRow(short, target, reached.item.id)]);
    },
  );

  it("raises the revision of the Item a kept short link reaches once for each new alias, and of no other Item", async () => {
    const [first, second] = ["https://t.co/firstname", "https://t.co/secondname"];
    const target = redditPost("raised");
    const revisions = () =>
      instance.database.rows(
        z.object({ item: z.number(), revision: z.number() }),
        "select item_id as item, revision from item_revisions order by item_id",
      );

    await paste(instance, "raised", { title: "Raised", url: target });

    const saved = await firstResolved(instance, first, target, target, "keep");

    assert.ok(saved !== null);
    await instance.settledItem(saved.item.id);

    const before = revisions();
    const raisedBy = (by: number) =>
      before.map(({ item, revision }) => ({
        item,
        revision: item === saved.item.id ? revision + by : revision,
      }));

    await firstResolved(instance, second, target, target, "keep");
    assert.deepEqual(revisions(), raisedBy(1));

    await firstResolved(instance, second, target, `${target}?observed=no`, "keep");
    assert.deepEqual(revisions(), raisedBy(1));
  });
});
