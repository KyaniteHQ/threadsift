import assert from "node:assert/strict";

import { it } from "vitest";

import { Instance, SECRET_KEY } from "./instance.ts";
import { paste, saveProvider } from "./library-fixtures.ts";

it("retries a Digest that failed for a wrong key when the Item still shows an older one", async () => {
  const instance = await Instance.start({ secretKey: SECRET_KEY });

  try {
    await instance.setUp();

    const id = await paste(instance, "older", { title: "Older", postText: "The text." });
    const owed = () =>
      instance.database.rowCount("jobs", "kind = 'digest' and item_id = ? and state <> 'done'", id);

    instance.database.exec("delete from supplied_digests");
    instance.database.exec(
      "update items set generation = generation + 1, digest_marker = 'key-refused' where id = ?",
      id,
    );
    assert.equal(instance.database.rowCount("digests", "item_id = ?", id), 1);
    assert.equal(owed(), 0);
    instance.database.exec("create table opened as select kind, item_id from jobs where 0");
    instance.database.exec(
      "create trigger note_opened after insert on jobs begin insert into opened values (new.kind, new.item_id); end",
    );
    await saveProvider(instance);
    assert.equal(instance.database.rowCount("opened", "kind = 'digest' and item_id = ?", id), 1);
  } finally {
    await instance.close();
  }
});

it("answers a retried Digest with its Item when the address of the Item changes meanwhile", async () => {
  const instance = await Instance.start({ secretKey: SECRET_KEY });

  try {
    await instance.setUp();

    const id = await paste(instance, "renamed", { title: "Older", postText: "The text." });

    instance.database.exec("delete from supplied_digests");
    instance.database.exec(
      "update items set generation = generation + 1, digest_marker = 'key-refused' where id = ?",
      id,
    );
    instance.database.exec(
      "create trigger renamed after update of digest_marker on items begin update items set normalized_url = normalized_url || '/renamed' where id = new.id; end",
    );

    const retried = await instance.send("POST", `/api/items/${String(id)}/digest`, {});

    assert.equal(retried.status, 200);
    assert.equal(
      instance.database.rowCount("items", "id = ? and normalized_url like '%/renamed'", id),
      1,
    );
  } finally {
    await instance.close();
  }
});
