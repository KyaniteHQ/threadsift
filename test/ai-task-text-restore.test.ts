import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";

import { z } from "zod";

import { cleanSentTexts } from "../src/core/compose/sent-text-cleanup.ts";
import { exportChanging, readyEntries, restoredCopy, rowsOf } from "./export-change-run.ts";
import { exportedZip, savedLibrary } from "./export-restore-fixtures.ts";
import { Instance } from "./instance.ts";
import { restoredDone, startedRestore } from "./restore-fixtures.ts";
import { entriesOf, entryOf, linesOf, recordLines, rootOf } from "./zip-fixtures.ts";

const TEXT_IN_ZIP = "text in the zip";

const NAMED_TASKS = ["select item_id, task_id from digests order by item_id"];

const texts = (instance: Instance) =>
  instance.database
    .rows(z.object({ inputs: z.string() }), "select inputs from ai_tasks order by id")
    .map(({ inputs }) => inputs);

const taskTexts = (lines: ReadonlyArray<string>) =>
  lines.map((line) => z.object({ id: z.number(), inputs: z.string() }).parse(JSON.parse(line)));

describe("a Restore of a zip whose tasks hold text", () => {
  let from: Instance;

  beforeEach(async () => {
    from = await Instance.start();
    await from.setUp();
    await savedLibrary(from, { inlineText: 1, fileText: 0 });
    from.database.exec(
      "insert into ai_tasks (kind, inputs, input_revision, executor, attempts, deadline, state, item_id) select 'digest', ?, generation, 'http', 1, 0, 'done', item_id from digests",
      TEXT_IN_ZIP,
    );
    from.database.exec(
      "update digests set task_id = (select id from ai_tasks where ai_tasks.item_id = digests.item_id)",
    );
  });

  afterEach(() => from.close());

  it("inserts each task with no text", async (t) => {
    const into = await Instance.start();

    t.after(() => into.close());
    await into.setUp();
    into.database.exec(
      "create trigger no_text before insert on ai_tasks when new.inputs <> '' begin select raise(abort, 'a restored task holds text'); end",
    );

    const zip = await exportedZip(from);

    assert.deepEqual(taskTexts(recordLines(await entriesOf(zip), "ai_tasks")), [
      { id: 1, inputs: TEXT_IN_ZIP },
    ]);
    await startedRestore(into, zip);
    await restoredDone(into);
    assert.deepEqual(texts(into), [""]);
    assert.deepEqual(rowsOf(into, NAMED_TASKS), rowsOf(from, NAMED_TASKS));
  });

  it("restores the task when the hourly cleanup empties it after the Export copied its text", async (t) => {
    const exported = await exportChanging(
      t,
      from,
      () => cleanSentTexts(from.core.db, Date.now()),
      "tail",
    );
    const entries = await readyEntries(from, exported);
    const changed = entryOf(entries, `${rootOf(entries)}changes/1/records/ai_tasks.1.jsonl`);

    assert.deepEqual(taskTexts(recordLines(entries, "ai_tasks")), [{ id: 1, inputs: TEXT_IN_ZIP }]);
    assert.deepEqual(taskTexts(linesOf(changed)), [{ id: 1, inputs: "" }]);
    await restoredCopy(entries, (into, status) => {
      assert.equal(status.state, "done", JSON.stringify(status));
      assert.deepEqual(texts(into), [""]);
      assert.deepEqual(rowsOf(into, NAMED_TASKS), rowsOf(from, NAMED_TASKS));
    });
  });
});
