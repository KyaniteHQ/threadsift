import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { openStorage } from "./proposal-storage-fixtures.ts";
import type { Storage } from "./proposal-storage-fixtures.ts";

const KEYS = [
  ["item", 1, true],
  ["topic", 1, true],
  ["index", 0, true],
  ["log", 0, true],
  ["log-month", 202_612, true],
  ["item", 0, false],
  ["topic", 0, false],
  ["item", -1, false],
  ["index", 5, false],
  ["log", 5, false],
  ["log-month", 0, false],
  ["log-month", 202_613, false],
  ["log-month", 202_600, false],
  ["log-month", 1_000_001, false],
  ["log-month", 202_601.5, false],
  ["item", 1.5, false],
] as const;

const INSERTS = {
  mirror_notes: (kind: string, key: number) =>
    `insert into mirror_notes (kind, subject_key) values ('${kind}', ${String(key)})`,
  mirror_files: (kind: string, key: number) =>
    `insert into mirror_files (path, kind, subject_key, sequence) values ('Threadsift/${kind}-${String(key)}.md', '${kind}', ${String(key)}, 1)`,
} as const;

describe("the Vault queue constraints hold which key each kind of note uses", () => {
  let storage: Storage;

  before(async () => {
    storage = await openStorage();
  });

  after(() => storage?.close());

  Object.entries(INSERTS).forEach(([table, statement]) => {
    KEYS.forEach(([kind, key, valid]) => {
      it(`${valid ? "accepts" : "refuses"} the key ${String(key)} of a ${kind} note in ${table}`, () => {
        const written = statement(kind, key);

        if (valid) {
          assert.doesNotThrow(() => {
            storage.database.exec(written);
          });
        } else {
          assert.throws(
            () => {
              storage.database.exec(written);
            },
            new RegExp(`${table}_subject_key`, "u"),
          );
        }
      });
    });
  });

  it("refuses to move a queued note to a key its kind does not use", () => {
    storage.database.exec("insert into mirror_notes (kind, subject_key) values ('item', 77)");

    assert.throws(() => {
      storage.database.exec("update mirror_notes set kind = 'index' where subject_key = 77");
    }, /mirror_notes_subject_key/u);
  });
});
