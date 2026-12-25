import assert from "node:assert/strict";

import { it } from "vitest";
import { z } from "zod";

import { commit } from "../src/core/kernel/change.ts";
import type { Change } from "../src/core/kernel/change.ts";
import { postDataWithdrawn } from "../src/features/x/core/x-check-withdraw.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { fullXItem } from "./x-withdraw-item.ts";

const POST = 1_000_000_000_000_020_000n;
const NOW = 1;

const Named = z.object({ name: z.string() });
const Row = z.record(z.string(), z.unknown());

const VARIES =
  /(?:^|_)(?:at|sequence|expires|until)$|^(?:lease|callback_hash|deadline|sealed_.*)$/u;

type Changes = Readonly<Record<string, Change>>;
type After = Parameters<typeof postDataWithdrawn>[2];

function libraryOf({ database: { rows } }: Instance) {
  const tables = rows(
    Named,
    "select name from sqlite_master where type = 'table' and name not like 'sqlite_%' and name not in ('sessions', 'owner')",
  );

  return Object.fromEntries(
    tables.map(({ name }) => [
      name,
      rows(Row, `select * from "${name}"`)
        .map((row) =>
          JSON.stringify(Object.entries(row).filter(([column]) => !VARIES.test(column))),
        )
        .toSorted(),
    ]),
  );
}

async function withdrawnIn(after: After, ordered: (changes: Changes) => Changes) {
  const instance = await Instance.start({ secretKey: SECRET_KEY });
  const { database } = instance;

  try {
    await instance.setUp();

    const { itemId } = await fullXItem(instance, POST);

    database.exec(
      "insert into ai_tasks (kind, item_id, inputs, input_revision, executor, attempts, deadline, state, result) values ('digest', ?, '{}', 1, 'caller', 1, 1, 'done', 'the words of the post')",
      itemId,
    );
    database.exec(
      "update digests set task_id = (select max(id) from ai_tasks) where item_id = ?",
      itemId,
    );
    assert.equal(database.rowCount("ai_tasks", "item_id = ?", itemId), 1);

    assert.ok(
      (await commit(
        instance.core.db,
        ordered(postDataWithdrawn(instance.core.db, itemId, after, NOW)),
      )) !== null,
    );
    assert.equal(database.rowCount("ai_tasks", "item_id = ?", itemId), 0);

    return libraryOf(instance);
  } finally {
    await instance.close();
  }
}

it.each<readonly [string, After]>([
  ["a post that is gone", "absent"],
  [
    "a post that is read again",
    { kind: "refresh", address: `https://x.com/someone/status/${String(POST)}`, revision: 1 },
  ],
])("leaves the same rows in whatever order the Changes of %s are given", async (_what, after) => {
  const given = await withdrawnIn(after, (changes) => changes);
  const reversed = await withdrawnIn(after, (changes) =>
    Object.fromEntries(Object.entries(changes).toReversed()),
  );

  assert.deepEqual(reversed, given);
});
