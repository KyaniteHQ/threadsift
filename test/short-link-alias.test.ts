import assert from "node:assert/strict";

import { afterAll, beforeAll, describe, it } from "vitest";
import { z } from "zod";

import { linksBegun } from "../src/features/paste/core/links-held.ts";
import { saveOpened } from "../src/features/paste/core/save-link.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { aliasRow, aliasesAt, firstResolved, pasteVia } from "./short-link-fixtures.ts";
import { xLink } from "./token-budget-fixtures.ts";

describe("a short link is kept as an alias of the Item it made or reached", () => {
  let instance: Instance;

  beforeAll(async () => {
    instance = await Instance.start();
    await instance.setUp();
  });

  afterAll(() => instance.close());

  it("reaches the aliased Item when the short link is pasted again", async () => {
    const short = "https://t.co/pastedagain";
    const aliased = await firstResolved(instance, short, xLink(907));

    assert.ok(aliased.kind === "saved");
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

      assert.ok(reached.kind === "saved");

      const total = await instance.itemTotal();

      const again = await firstResolved(instance, short, xLink(913), existing);

      assert.ok(again.kind === "saved" && !again.created);
      assert.equal(again.item.id, reached.item.id);
      assert.equal(await instance.itemTotal(), total);
      assert.deepEqual(aliasesAt(instance, short), [aliasRow(short, target, reached.item.id)]);
    },
  );

  it("does not wait for a try when a Paste of it fails after another Paste of it reached the Item", async () => {
    const short = "https://t.co/failedlate";
    const { trying } = await linksBegun(instance.core.db, [short]);
    const reached = await firstResolved(instance, short, xLink(914));

    assert.ok(reached.kind === "saved");

    const late = await saveOpened(
      instance.core,
      { pasted: short, existing: "refresh", addedByToken: null },
      { kind: "unsaved", state: "unreached", address: short },
      trying,
    );

    assert.ok(late.kind === "saved" && !late.created);
    assert.equal(late.item.id, reached.item.id);
    assert.equal(instance.database.rowCount("waiting_links"), 0);
  });

  it("raises the revision of the Item a kept short link reaches once for each new alias, and of no other Item", async () => {
    const [first, second] = ["https://t.co/firstname", "https://t.co/secondname"];
    const target = "https://example.com/raised";
    const revisions = () =>
      instance.database.rows(
        z.object({ item: z.number(), revision: z.number() }),
        "select item_id as item, revision from item_revisions order by item_id",
      );

    await paste(instance, "raised", { title: "Raised", url: target });

    const saved = await firstResolved(instance, first, target, "keep");

    assert.ok(saved.kind === "saved");
    await instance.settledItem(saved.item.id);

    const before = revisions();
    const raisedBy = (by: number) =>
      before.map(({ item, revision }) => ({
        item,
        revision: item === saved.item.id ? revision + by : revision,
      }));

    await firstResolved(instance, second, target, "keep");
    assert.deepEqual(revisions(), raisedBy(1));

    await firstResolved(instance, second, `${target}?utm_source=again`, "keep");
    assert.deepEqual(revisions(), raisedBy(1));
  });
});
