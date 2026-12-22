import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { exportedZip } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import {
  settledAfterRetries,
  restoreProgress,
  restoreStatus,
  restoredDone,
  startedRestore,
} from "./restore-fixtures.ts";
import { entriesOf, manifestOf } from "./zip-fixtures.ts";

const databaseNameOf = async (instance: Instance) => (await restoreStatus(instance)).database;

const FIRST_TABLE = "topics";

async function gaveUpHeld(instance: Instance, run: () => Promise<number>, held: string) {
  instance.database.exec(
    `create trigger held before insert on ${held} begin select raise(abort, 'held'); end`,
  );

  try {
    const id = await run();
    await settledAfterRetries(instance, "paused");

    return id;
  } finally {
    instance.database.exec("drop trigger if exists held");
  }
}

export async function resumedAfterGiveUps(t: TestContext, zip: Uint8Array): Promise<void> {
  const into = await Instance.start();

  t.after(() => into.close());
  await into.setUp();

  const { tables } = manifestOf(await entriesOf(zip));
  const named = await databaseNameOf(into);
  const id = await gaveUpHeld(into, () => startedRestore(into, zip), FIRST_TABLE);
  const resumed = async () => {
    assert.equal((await into.send("POST", `/api/restore/${String(id)}/resume`)).status, 202);

    return id;
  };
  const progress = restoreProgress(into, id);

  assert.deepEqual(
    [progress.phase, progress.restored, await databaseNameOf(into)],
    ["generation-tables", "{}", named],
  );
  await gaveUpHeld(into, resumed, "notes");

  const renamed = await databaseNameOf(into);

  assert.deepEqual(
    [into.database.rowCount("topics") > 0, into.database.rowCount("notes"), renamed === named],
    [true, 0, false],
  );
  await resumed();

  const done = await restoredDone(into);
  const last = await databaseNameOf(into);

  assert.deepEqual(
    Object.entries(tables).filter(([table, { rows }]) => done.restored[table] !== rows && rows > 0),
    [],
  );
  assert.deepEqual([last === named, last === renamed], [false, false]);
}

async function identityChanges(zip: Uint8Array): Promise<number> {
  const into = await Instance.start();

  try {
    await into.setUp();
    into.database.exec("create table identity_changes (value text not null)");
    into.database.exec(
      "create trigger identity_changed after update of value on database_identity begin insert into identity_changes values (new.value); end",
    );
    await startedRestore(into, zip);
    await restoredDone(into);

    return into.database.rowCount("identity_changes");
  } finally {
    await into.close();
  }
}

export async function identityChangesBySeededRestore(): Promise<readonly [number, number]> {
  const empty = await Instance.start();

  try {
    await empty.setUp();

    const seededOnly = await identityChanges(await exportedZip(empty));

    assert.equal(
      (await empty.send("PUT", "/api/settings/reddit", { archiveFill: false })).status,
      200,
    );

    return [seededOnly, await identityChanges(await exportedZip(empty))];
  } finally {
    await empty.close();
  }
}
