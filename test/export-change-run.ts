import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { z } from "zod";

import { ExportStatusSchema, StartedExportSchema } from "../src/core/contract/export-contract.ts";
import { exportFilesPrefix } from "../src/core/contract/file-keys.ts";
import { downloadedZip, firstLongText, savedLibrary } from "./export-restore-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { until } from "./library-fixtures.ts";
import { settledRestore, startedRestore } from "./restore-fixtures.ts";
import { entriesOf, zipOf } from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

const EXPORT_ROOT = exportFilesPrefix(0).slice(0, -2);

const EXPORT_DEADLINE_MS = 180_000;

const PART = /\/part-/u;

const TAIL = /\/tail-/u;

const Row = z.record(z.string(), z.unknown());

type Moment = "first" | "tail" | "every";

type Settled = Awaited<ReturnType<typeof settledRestore>>;

export async function instanceWithLongText() {
  const instance = await Instance.start();

  await instance.setUp();

  const library = await savedLibrary(instance, { inlineText: 1, fileText: 1 });

  return { instance, itemId: firstLongText(library).id };
}

export async function exportChanging(
  t: TestContext,
  instance: Instance,
  change: () => Promise<void> | void,
  moment: Moment = "first",
) {
  const files = instance.core.files;
  const put = files.put.bind(files);
  let changes = 0;
  let tails = 0;
  const mocked = t.mock.method(files, "put", async (key: string, bytes: Uint8Array) => {
    const piece = key.startsWith(EXPORT_ROOT);
    const due =
      moment === "every" ? PART.test(key) : changes === 0 && (moment === "first" || TAIL.test(key));

    tails += piece && TAIL.test(key) ? 1 : 0;

    if (piece && due) {
      changes += 1;
      await change();
    }

    await put(key, bytes);
  });

  try {
    const { id } = await instance.read("POST", "/api/export", StartedExportSchema);
    const status = await until(
      "the Export has stopped running",
      () => instance.read("GET", "/api/export", ExportStatusSchema),
      ({ state }) => state !== "running",
      EXPORT_DEADLINE_MS,
    );

    return { id, status, changes, tails };
  } finally {
    mocked.mock.restore();
  }
}

type Changed = Awaited<ReturnType<typeof exportChanging>>;

export async function readyEntries(instance: Instance, { id, status }: Changed): Promise<Entries> {
  assert.equal(status.state, "ready", JSON.stringify(status));

  return entriesOf(await downloadedZip(instance, id));
}

export async function restoredCopy(
  entries: Entries,
  check: (into: Instance, status: Settled) => Promise<void> | void,
): Promise<void> {
  const into = await Instance.start({ secretKey: SECRET_KEY });

  try {
    await into.setUp();
    await startedRestore(into, zipOf(entries));
    await check(into, await settledRestore(into, ["done", "failed"]));
  } finally {
    await into.close();
  }
}

export const rowsOf = (instance: Instance, queries: ReadonlyArray<string>) =>
  queries.map((query) => instance.database.rows(Row, query));

export async function assertRestoredAlike(
  source: Instance,
  entries: Entries,
  queries: ReadonlyArray<string>,
): Promise<void> {
  const held = rowsOf(source, queries);

  await restoredCopy(entries, (into, status) => {
    assert.equal(status.state, "done", JSON.stringify(status));
    assert.deepEqual(rowsOf(into, queries), held);
  });
}
