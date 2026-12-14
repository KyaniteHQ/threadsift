import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import {
  EXPORT_SLICE_BYTES,
  NO_TALLY,
  REPLACED_ATTEMPTS,
  tallyOf,
} from "../src/core/contract/export-contract.ts";
import { exportRuns } from "../src/core/kernel/schema.ts";
import { guardMissWrites } from "../src/features/export/core/export-checkpoint.ts";
import {
  CHILD_TABLES,
  ExportReplacementRefused,
  PLAN_STATEMENTS,
  PUBLISH_STATEMENTS,
  SLICE_STATEMENTS,
} from "../src/features/export/core/export-end-slice.ts";
import { endOfSlice } from "../src/features/export/core/export-end.ts";
import type { EndInput } from "../src/features/export/core/export-end.ts";
import { instanceWithLongText } from "./export-refresh-fixtures.ts";
import { ahead, postTextKey } from "./file-store-fixtures.ts";
import type { Instance } from "./instance.ts";

const ITEM_STATEMENTS = PLAN_STATEMENTS + PUBLISH_STATEMENTS + CHILD_TABLES.length;

const SLICES_CAP = 2 * REPLACED_ATTEMPTS;

type Ended = Awaited<ReturnType<typeof endOfSlice>>;

type Slices = ReadonlyArray<readonly [reads: number, tries: number | undefined]>;

interface TextReads {
  count: number;
  restartAt: number;
}

interface Held {
  readonly itemId: number;
  readonly ended: Ended;
  readonly text: TextReads;
  readonly changedBack: number;
}

interface Missed {
  readonly refused: string | null;
  readonly reads: number;
  readonly slices: Slices;
}

function readsOfText(t: TestContext, instance: Instance, itemId: number): TextReads {
  const get = instance.core.files.get.bind(instance.core.files);
  const text: TextReads = { count: 0, restartAt: 1 };

  t.mock.method(instance.core.files, "get", (key: string) => {
    text.count += key === postTextKey(itemId) ? 1 : 0;
    if (key === postTextKey(itemId) && text.count === text.restartAt) ahead(instance, [itemId], 1);

    return get(key);
  });

  return text;
}

function startOf(itemId: number): EndInput {
  return {
    naming: { exportId: 2 ** 30, part: 1, job: 1, attempt: 1 },
    seen: { items: [], digests: [] },
    root: "missed",
    createdAt: 0,
    position: 0,
    cursor: itemId - 1,
    used: 0,
    items: 0,
    statements: 0,
    tally: NO_TALLY,
  };
}

async function sliceOrRefusal(instance: Instance, input: Readonly<EndInput>) {
  try {
    return await endOfSlice(instance.core, input, 0);
  } catch (error) {
    if (error instanceof ExportReplacementRefused) return error;
    throw error;
  }
}

async function missedSlices(instance: Instance, held: Held, slices: Slices): Promise<Missed> {
  const { itemId, ended, text } = held;
  const [run] = await instance.core.db.select().from(exportRuns);

  assert.ok(run, "the Export row");
  const start = startOf(itemId);
  const slice = await sliceOrRefusal(instance, {
    ...start,
    naming: { ...start.naming, job: slices.length + 2 },
    cursor: ended.cursor,
    position: ended.position,
    tally: tallyOf(run),
  });

  if (slice instanceof ExportReplacementRefused) {
    return { refused: slice.reason, reads: text.count, slices };
  }

  const next = [
    ...slices,
    [text.count, slice.published.find(([id]) => id === itemId)?.[2]] as const,
  ];

  if (next.length === SLICES_CAP) return { refused: null, reads: text.count, slices: next };
  ahead(instance, [itemId], 1);
  const [miss] = await guardMissWrites(instance.core.db, run, slice.published);

  assert.ok(miss, "the checkpoint records the miss");
  await instance.core.db.batch([miss]);
  ahead(instance, [itemId], held.changedBack);

  return missedSlices(instance, held, next);
}

function heldIn(instance: Instance, ended: Ended): void {
  instance.database.exec("delete from exports");
  instance.database.exec(
    "insert into exports (state, created_at, updated_at, parts, tally) values ('running', 1, 1, 1, ?)",
    JSON.stringify({ ...NO_TALLY, replaced: ended.replaced }),
  );
}

function oneTryPerRead(firstTry: number): Missed {
  const slices = Array.from({ length: REPLACED_ATTEMPTS + 1 - firstTry }, (_, at) => {
    const tries = firstTry + at;

    return [tries, tries] as const;
  });

  return { refused: "attempts", reads: REPLACED_ATTEMPTS, slices };
}

async function stampedPartial(instance: Instance, itemId: number, text: TextReads) {
  const start = startOf(itemId);
  const measured = await endOfSlice(instance.core, start, 0);
  const itemBytes = measured.files
    .filter(({ name }) => name.includes(`/again/1/items/${String(itemId)}/`))
    .reduce((sum, { bytes }) => sum + bytes.length, 0);

  text.count = 0;

  return endOfSlice(instance.core, { ...start, used: EXPORT_SLICE_BYTES - itemBytes }, 0);
}

export async function assertOneTryPerRead(t: TestContext): Promise<void> {
  const { instance, itemId } = await instanceWithLongText();

  try {
    const text = readsOfText(t, instance, itemId);
    const paused = await endOfSlice(
      instance.core,
      { ...startOf(itemId), statements: SLICE_STATEMENTS - ITEM_STATEMENTS - 1 },
      0,
    );

    assert.deepEqual(
      [paused.replaced.partial?.attempt, paused.replaced.partial?.stamp, text.count],
      [2, null, 1],
      "the restart paused before its read",
    );
    heldIn(instance, paused);
    const unread = await missedSlices(
      instance,
      { itemId, ended: paused, text, changedBack: 0 },
      [],
    );

    text.restartAt = 0;
    const stamped = await stampedPartial(instance, itemId, text);

    assert.notEqual(stamped.replaced.partial?.stamp ?? null, null, "the partial holds its stamp");
    heldIn(instance, stamped);
    const changedBack = { itemId, ended: stamped, text, changedBack: -1 };

    assert.deepEqual(
      [unread, await missedSlices(instance, changedBack, [])],
      [oneTryPerRead(2), oneTryPerRead(1)],
    );
  } finally {
    await instance.close();
  }
}
