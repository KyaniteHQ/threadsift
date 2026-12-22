import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { restoreAnswerSchema } from "../src/core/contract/restore-contract.ts";
import { listedKeys } from "../src/core/kernel/file-pages.ts";
import type { Instance } from "./instance.ts";
import {
  gaveUpInFiles,
  movedToPhase,
  restoreProgress,
  settledRestore,
  unblockItemFiles,
} from "./restore-fixtures.ts";
import type { MovedPhase } from "./restore-fixtures.ts";
import { legacyUpload } from "./restore-legacy.ts";
import { withInstance } from "./topic-accept-fixtures.ts";

const HELD_LINK = "https://x.com/someone/status/3500000009";

export const ControlAnswerSchema = restoreAnswerSchema("superseded", "not-resumable");

export async function stagedInCheck(instance: Instance, zip: Uint8Array): Promise<number> {
  const id = await legacyUpload(instance, zip);

  instance.database.exec("update restores set state = 'running', phase = 'check' where id = ?", id);
  instance.database.exec("insert into restore_changes values ('notes', '[1]', 1)");

  return id;
}

async function refusedInPhase(
  t: TestContext,
  instance: Instance,
  zip: Uint8Array,
  phase: MovedPhase,
): Promise<void> {
  const sent = (method: string, id: number, action = "") =>
    instance.send(method, `/api/restore/${String(id)}${action}`);
  const id = await gaveUpInFiles(t, instance, zip);

  unblockItemFiles(instance);
  movedToPhase(instance, id, phase);
  instance.database.exec("insert into d1_migrations (name) values ('9999_newer.sql')");

  const held = restoreProgress(instance, id);

  assert.equal((await sent("POST", id, "/resume")).status, 202);

  const failed = await settledRestore(instance, ["failed"]);

  assert.equal(failed.failure, "other-release", phase);
  assert.deepEqual(restoreProgress(instance, id), { ...held, state: "failed" }, phase);
  assert.deepEqual(await listedKeys(instance.core.files, "items/"), []);
  assert.equal(instance.database.rowCount("items"), 2);
  assert.equal((await instance.send("POST", "/api/items", { url: HELD_LINK })).status, 503);
  assert.equal((await sent("DELETE", id)).status, 202);
  await settledRestore(instance, ["cancelled"]);
  assert.equal((await instance.send("POST", "/api/items", { url: HELD_LINK })).status, 201);
}

export async function refusedInPhases(
  t: TestContext,
  instance: Instance,
  zip: Uint8Array,
  [first, ...others]: readonly [MovedPhase, ...Array<MovedPhase>],
): Promise<void> {
  await refusedInPhase(t, instance, zip, first);
  await others.reduce(
    (previous, phase) =>
      previous.then(() => withInstance((other) => refusedInPhase(t, other, zip, phase))),
    Promise.resolve(),
  );
}
