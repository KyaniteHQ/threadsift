import assert from "node:assert/strict";

import { it } from "vitest";
import type { TestContext } from "vitest";

import { ItemResponseSchema } from "../src/core/contract/item-route-wire.ts";
import { MINUTE_MS } from "../src/core/contract/time-units.ts";
import { Instance } from "./instance.ts";
import { NO_AI_ADDRESS, paste, saveProvider, tickedAt } from "./library-fixtures.ts";

async function keyRefused(t: TestContext, slug: string) {
  const instance = await Instance.start({ fakeAiAddress: NO_AI_ADDRESS });

  t.onTestFinished(() => instance.close());
  await instance.setUp();

  const id = await paste(instance, slug, { title: "Older", postText: "The text." });

  instance.database.exec("delete from supplied_digests");
  instance.database.exec(
    "update items set generation = generation + 1, digest_marker = 'key-refused' where id = ?",
    id,
  );

  return { instance, id };
}

it("retries a Digest that failed for a wrong key when the Item still shows an older one", async (t) => {
  const { instance, id } = await keyRefused(t, "older");
  const owed = () =>
    instance.database.rowCount("jobs", "kind = 'digest' and item_id = ? and state <> 'done'", id);

  assert.equal(instance.database.rowCount("digests", "item_id = ?", id), 1);
  assert.equal(owed(), 0);
  instance.database.exec("create table opened as select kind, item_id from jobs where 0");
  instance.database.exec(
    "create trigger note_opened after insert on jobs begin insert into opened values (new.kind, new.item_id); end",
  );
  await saveProvider(instance);
  await tickedAt(instance, Date.now() + MINUTE_MS);
  assert.equal(instance.database.rowCount("opened", "kind = 'digest' and item_id = ?", id), 1);
});

it("answers a retried Digest with its Item when the address of the Item changes meanwhile", async (t) => {
  const { instance, id } = await keyRefused(t, "renamed");

  instance.database.exec(
    "create trigger renamed after update of digest_marker on items begin update items set normalized_url = normalized_url || '/renamed' where id = new.id; end",
  );

  const retried = await instance.send("POST", `/api/v1/items/${String(id)}/digest`, {});

  assert.equal(retried.status, 200);
  assert.equal(ItemResponseSchema.parse(JSON.parse(retried.body)).item.id, id);
  assert.equal(
    instance.database.rowCount("items", "id = ? and normalized_url like '%/renamed'", id),
    1,
  );
});
