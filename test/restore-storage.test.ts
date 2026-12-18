import assert from "node:assert/strict";
import type { DatabaseSync } from "node:sqlite";
import { after, before, describe, it } from "node:test";

import { openStorage } from "./proposal-storage-fixtures.ts";
import type { Storage } from "./proposal-storage-fixtures.ts";

type RestoreRow = Readonly<{
  state: string;
  phase: string;
  failure: string | null;
  finishedAt: number | null;
  wrote: number;
}>;

const UPLOADING: RestoreRow = {
  state: "uploading",
  phase: "upload",
  failure: null,
  finishedAt: null,
  wrote: 0,
};

const RUNNING: RestoreRow = { ...UPLOADING, state: "running", phase: "tables", wrote: 1 };

const PAUSED: RestoreRow = { ...RUNNING, state: "paused", phase: "files" };

const CANCELLING: RestoreRow = { ...RUNNING, state: "cancelling", phase: "undoing" };

const CANCEL_FAILED: RestoreRow = { ...CANCELLING, state: "cancel-failed" };

const FAILED: RestoreRow = { ...UPLOADING, state: "failed", phase: "check", failure: "format" };

const DONE: RestoreRow = { ...RUNNING, state: "done", phase: "finish", finishedAt: 1 };

const CANCELLED: RestoreRow = { ...CANCELLING, state: "cancelled", finishedAt: 1 };

const WRITTEN_BY_THE_RESTORE = [
  UPLOADING,
  RUNNING,
  PAUSED,
  CANCELLING,
  CANCEL_FAILED,
  FAILED,
  { ...FAILED, phase: "upload", failure: "too-many-entries" },
  DONE,
  CANCELLED,
];

describe("a Restore row keeps its failure, phase and end time with its state", () => {
  let storage: Storage;
  let database: DatabaseSync;

  before(async () => {
    storage = await openStorage();
    database = storage.database;
  });

  after(() => storage?.close());

  const inserted = ({ state, phase, failure, finishedAt, wrote }: RestoreRow) =>
    database
      .prepare(
        "insert into restores (state, phase, failure, finished_at, wrote, bytes, parts, part_bytes, created_at, updated_at) values (?, ?, ?, ?, ?, 1, 1, 1, 0, 0)",
      )
      .run(state, phase, failure, finishedAt, wrote);

  const refused = (row: RestoreRow, message: RegExp) => {
    assert.throws(() => inserted(row), message);
  };

  it("holds a row of each state as the Restore writes it", () => {
    for (const row of WRITTEN_BY_THE_RESTORE) {
      assert.doesNotThrow(() => inserted(row), row.state);
      database.exec("delete from restores");
    }
  });

  it("refuses a failed Restore without a failure and a failure on any other state", () => {
    refused({ ...FAILED, failure: null }, /restores_failure/u);
    refused({ ...RUNNING, failure: "format" }, /restores_failure/u);
    refused({ ...DONE, failure: "format" }, /restores_failure/u);
  });

  it("refuses an end time on a Restore that has not ended and none on one that has", () => {
    refused({ ...RUNNING, finishedAt: 1 }, /restores_finished/u);
    refused({ ...DONE, finishedAt: null }, /restores_finished/u);
  });

  it("refuses the undoing phase unless the Restore is cancelling or has ended", () => {
    refused({ ...RUNNING, phase: "undoing" }, /restores_phase/u);
    refused({ ...FAILED, phase: "undoing" }, /restores_phase/u);
    refused({ ...CANCELLING, phase: "tables" }, /restores_phase/u);
    refused({ ...CANCEL_FAILED, phase: "tables" }, /restores_phase/u);
  });

  it("refuses a state or a wrote value the code does not list", () => {
    refused({ ...UPLOADING, state: "unknown" }, /restores_values/u);
    refused({ ...RUNNING, wrote: 2 }, /restores_wrote/u);
  });

  it("lets one Restore be open, whichever open state it is in", () => {
    inserted(PAUSED);
    refused(UPLOADING, /UNIQUE/u);
    refused(CANCELLING, /UNIQUE/u);
    assert.doesNotThrow(() => inserted(FAILED));
    database.exec("delete from restores");
  });
});
