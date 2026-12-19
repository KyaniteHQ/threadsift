import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { after, before, describe, it } from "node:test";

import { openStorage } from "./proposal-storage-fixtures.ts";
import type { Storage } from "./proposal-storage-fixtures.ts";

describe("the disagreement Pin constraints hold one ordered pair, one reason and its Items", () => {
  let storage: Storage;
  let database: DatabaseSync;

  before(async () => {
    storage = await openStorage();
    database = storage.database;
    database.exec(`
      insert into items (id, source, kind, normalized_url, original_url, saved_at) values
        (1, 'article', 'article', 'u1', 'u1', 1),
        (2, 'article', 'article', 'u2', 'u2', 2),
        (3, 'article', 'article', 'u3', 'u3', 3);
    `);
  });

  after(() => storage?.close());

  const insert = (low: number, high: number, reason = "They disagree."): void => {
    database
      .prepare(
        "insert into disagreement_pins (low_item_id, high_item_id, low_digest, high_digest, reason, created_at) values (?, ?, 1, 2, ?, 0)",
      )
      .run(low, high, reason);
  };

  it("refuses a pair whose Items are equal or out of order, on insert and on update", () => {
    assert.throws(() => {
      insert(1, 1);
    }, /disagreement_pins_order/u);
    assert.throws(() => {
      insert(2, 1);
    }, /disagreement_pins_order/u);

    insert(1, 2);
    assert.throws(() => {
      database.exec("update disagreement_pins set low_item_id = high_item_id");
    }, /disagreement_pins_order/u);
    assert.throws(() => {
      database.exec("update disagreement_pins set low_item_id = 3");
    }, /disagreement_pins_order/u);
  });

  it("refuses an empty reason, on insert and on update", () => {
    assert.throws(() => {
      insert(1, 3, "");
    }, /disagreement_pins_reason/u);
    assert.throws(() => {
      database.exec("update disagreement_pins set reason = ''");
    }, /disagreement_pins_reason/u);
  });

  it("refuses a second Pin for one pair and a Pin of an Item that does not exist", () => {
    assert.throws(() => {
      insert(1, 2);
    }, /UNIQUE/u);
    assert.throws(() => {
      insert(1, 99);
    }, /FOREIGN KEY/u);
  });

  it("deletes a Pin with either of its Items", () => {
    insert(1, 3);
    database.exec("delete from items where id = 3");
    assert.equal(
      database
        .prepare("select count(*) as n from disagreement_pins where high_item_id = 3")
        .get()?.["n"],
      0,
    );
    database.exec("delete from items where id = 1");
    assert.equal(database.prepare("select count(*) as n from disagreement_pins").get()?.["n"], 0);
  });
});
