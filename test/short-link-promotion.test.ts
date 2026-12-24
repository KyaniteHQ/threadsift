import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";

import { parseLink } from "../src/core/contract/links.ts";
import { Instance } from "./instance.ts";
import {
  aliasRow,
  aliasesAt,
  failedUnder,
  firstResolved,
  pasteVia,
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
});
