import assert from "node:assert/strict";

import { it } from "vitest";
import type { TestContext } from "vitest";
import { z } from "zod";

import {
  RESTORE_ANCHOR_BYTES,
  RESTORE_ANCHOR_ITEMS,
  RESTORE_ANCHOR_READ_BYTES,
  RESTORE_ANCHOR_TOGETHER,
} from "../src/core/contract/restore-contract.ts";
import { exportedZip } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { paste } from "./library-fixtures.ts";
import { keepPassage, textHolding } from "./lost-highlight-fixtures.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";

const PlaceSchema = z.object({
  item: z.number(),
  status: z.string(),
  start: z.number().nullable(),
});

const PLACES = "select item_id as item, status, start from highlights order by item_id";

const LONG_TEXT_BYTES = RESTORE_ANCHOR_BYTES / 2;

const LONG_ITEMS = RESTORE_ANCHOR_READ_BYTES / LONG_TEXT_BYTES;

const SUN = "🌞";

const LONG_TEXT = SUN.repeat(LONG_TEXT_BYTES / Buffer.byteLength(SUN));

async function started(t: TestContext): Promise<Instance> {
  const instance = await Instance.start();
  t.onTestFinished(() => instance.close());
  await instance.setUp();

  return instance;
}

it("places every Highlight again, also after a step that stopped at its limit of text or Items", async (t) => {
  const source = await started(t);
  const slugs = Array.from(
    { length: LONG_ITEMS + RESTORE_ANCHOR_ITEMS + RESTORE_ANCHOR_TOGETHER },
    (_, at) => at,
  );

  for (const at of slugs) {
    const text = `${at < LONG_ITEMS ? LONG_TEXT : ""}${textHolding("marked passage")}`;
    const id = await paste(source, `marked-${String(at)}`, {
      title: `Item ${String(at)}`,
      postText: text,
    });

    await keepPassage(source, id, "marked passage");
  }

  const placed = source.database.rows(PlaceSchema, PLACES);

  source.database.exec("update highlights set start = 0");

  const zip = await exportedZip(source);
  const target = await started(t);

  await startedRestore(target, zip);
  await restoredDone(target);

  assert.equal(placed.length, slugs.length);
  assert.ok(placed.every(({ status, start }) => status === "attached" && start !== 0));
  assert.deepEqual(target.database.rows(PlaceSchema, PLACES), placed);
});
