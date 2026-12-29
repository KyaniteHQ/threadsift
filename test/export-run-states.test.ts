import assert from "node:assert/strict";
import { inspect } from "node:util";

import { eq } from "drizzle-orm";
import { afterEach, beforeEach, describe, it } from "vitest";

import { NO_TALLY } from "../src/core/contract/export-contract.ts";
import {
  copyRemoved,
  copyRemoving,
  endedExport,
  exportAdvanced,
  exportExpired,
  exportRemoving,
  openedExport,
  retiredExports,
} from "../src/core/export-runs/export-state.ts";
import { exportRuns, jobs, libraryChanges } from "../src/core/schema/schema.ts";
import { instanceDatabase } from "./instance-database.ts";
import { storedItem } from "./reading-fixtures.ts";

type State = (typeof exportRuns.$inferSelect)["state"];

const NOW = 5000;

const PROGRESS = {
  stream: "items",
  cursor: 7,
  entries: 1,
  dataBytes: 2,
  dirBytes: 3,
  parts: 1,
  tally: JSON.stringify(NO_TALLY),
};

describe("the state of an Export", () => {
  let stored: ReturnType<typeof instanceDatabase>;

  beforeEach(() => {
    stored = instanceDatabase();
  });

  afterEach(() => {
    stored[Symbol.dispose]();
  });

  const run = async (state: State) => {
    const [row] = await stored.db
      .insert(exportRuns)
      .values({ state, createdAt: 1, updatedAt: 1, tally: "{}", changesFrom: 0 })
      .returning({ id: exportRuns.id });

    assert.ok(row !== undefined);

    return row.id;
  };

  const shown = async (id: number) => {
    const [row] = await stored.db.select().from(exportRuns).where(eq(exportRuns.id, id));

    return [row?.state, row?.failure];
  };

  it("stays ended when its last slice lands late", async () => {
    const { db } = stored;
    const ended = await run("failed");
    const running = await run("running");

    await exportAdvanced(db, ended, PROGRESS, 10);
    await exportAdvanced(db, running, PROGRESS, 10);

    assert.equal((await shown(ended))[0], "failed");
    assert.equal((await shown(running))[0], "ready");
  });

  it("is replaced by a new one only when it is ready, and the new one starts after the last change", async () => {
    const { db } = stored;

    await db.insert(libraryChanges).values([
      { tableName: "items", rowKey: "[1]" },
      { tableName: "items", rowKey: "[2]" },
    ]);

    const ready = await run("ready");
    const [[replaced], [opened]] = await db.batch(openedExport(db, NOW));

    assert.ok(opened !== undefined);
    assert.equal(replaced?.id, ready);
    assert.deepEqual(await shown(ready), ["failed", "replaced"]);

    const rows = await db.select().from(exportRuns).orderBy(exportRuns.id);

    assert.deepEqual(
      rows.map(({ updatedAt }) => updatedAt),
      [NOW, NOW],
    );
    assert.equal(rows[1]?.changesFrom, 2);

    await assert.rejects(Promise.resolve(db.batch(openedExport(db, NOW))), (error) =>
      inspect(error).includes("UNIQUE constraint failed"),
    );
    assert.deepEqual(await shown(opened.id), ["running", null]);
  });

  it("ends early only while it runs", async () => {
    const { db } = stored;
    const ready = await run("ready");

    await endedExport(db, eq(exportRuns.id, ready), "cancelled");
    assert.deepEqual(await shown(ready), ["ready", null]);
  });

  it("ends with the reason it is given while it runs", async () => {
    const { db } = stored;
    const running = await run("running");

    await endedExport(db, eq(exportRuns.id, running), "cancelled");
    assert.deepEqual(await shown(running), ["failed", "cancelled"]);
  });

  it("ends when a post is removed from X, whether it runs or is ready", async () => {
    const { db } = stored;

    for (const state of ["ready", "running"] as const) {
      const id = await run(state);

      for (const write of retiredExports(db, NOW)) await db.batch([write]);
      assert.deepEqual(await shown(id), ["failed", "x-post-removed"]);
    }
  });

  it("has no job left when a post is removed from X, and the other jobs stay open", async () => {
    const { db } = stored;

    const exportId = await run("running");
    const itemId = await storedItem(db);

    const queued = { state: "queued", attempts: 0, staleRequeues: 0, nextAttemptAt: 0 } as const;

    await db.insert(jobs).values([
      { ...queued, kind: "export", exportId },
      { ...queued, kind: "related_pick", itemId },
    ]);
    for (const write of retiredExports(db, NOW)) await db.batch([write]);

    assert.deepEqual(
      await db.select({ kind: jobs.kind, state: jobs.state }).from(jobs).orderBy(jobs.id),
      [
        { kind: "export", state: "done" },
        { kind: "related_pick", state: "queued" },
      ],
    );
  });

  it("stays marked for deletion when a late upload marked it again while its object was deleted", async () => {
    const { db } = stored;
    const id = await run("failed");
    await db
      .update(exportRuns)
      .set({ copyUrl: "https://s3.invalid/copies/a.zip", copyLayout: "", copyState: "removing" })
      .where(eq(exportRuns.id, id));
    await copyRemoving(db, id);
    await copyRemoved(db, { id, updatedAt: 1 });

    const [row] = await db.select().from(exportRuns).where(eq(exportRuns.id, id));

    assert.equal(row?.copyState, "removing");
  });

  it("holds the time a running Export was ended for a removed X post, so the next Daily copy waits its hour", async () => {
    const { db } = stored;
    const id = await run("running");

    for (const write of retiredExports(db, NOW)) await db.batch([write]);

    const [row] = await db.select().from(exportRuns).where(eq(exportRuns.id, id));

    assert.equal(row?.finishedAt, NOW);
  });

  it("is marked before its files go, and expired only after that", async () => {
    const { db } = stored;
    const id = await run("ready");

    await exportExpired(db, id);
    assert.equal((await shown(id))[0], "ready");
    await exportRemoving(db, id);
    assert.equal((await shown(id))[0], "removing");
    await exportExpired(db, id);
    assert.equal((await shown(id))[0], "expired");
  });
});
