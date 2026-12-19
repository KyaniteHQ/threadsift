import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";

import { z } from "zod";

import { runWeek } from "./disagreement-fixtures.ts";
import { Instance, SECRET_KEY } from "./instance.ts";
import { paste, saveProvider, until } from "./library-fixtures.ts";
import { insertedXItem } from "./x-intake-fixtures.ts";
import { appliedUnderLease } from "./x-lease-apply.ts";
import { allJudged, storedForVerification, valueOf } from "./x-verify-job-fixtures.ts";
import { WITHDRAWN_DIGEST } from "./x-withdraw-fixtures.ts";

const STATUS = "1000000000000000801";
const KEPT_TITLE = "Kept SQLite backups";
const READING_KINDS = ["disagreement_proposals", "related_pick", "topic_overview"];
const SENT_TEXT = [
  WITHDRAWN_DIGEST.title,
  ...WITHDRAWN_DIGEST.summary.split("\n"),
  ...WITHDRAWN_DIGEST.keyPoints,
];

const TaskSchema = z.object({
  id: z.number(),
  kind: z.string(),
  state: z.string(),
  inputs: z.string(),
  item_id: z.number().nullable(),
});

const kindsOf = (rows: ReadonlyArray<{ readonly kind: string }>) =>
  [...new Set(rows.map(({ kind }) => kind))].toSorted();

const kept = (rows: ReadonlyArray<z.infer<typeof TaskSchema>>) =>
  rows.map(({ id, kind, state, inputs }) => [id, kind, state, inputs.includes(KEPT_TITLE)]);

describe("the Daily check takes the text of an Item whose X post it removes out of the stored inputs of the AI tasks that read it", () => {
  let instance: Instance;

  const tasks = (where: string, ...params: ReadonlyArray<number | string>) =>
    instance.database.rows(
      TaskSchema,
      `select id, kind, state, inputs, item_id from ai_tasks where ${where} order by id`,
      ...params,
    );
  const holding = () =>
    tasks(SENT_TEXT.map(() => "instr(inputs, ?) > 0").join(" or "), ...SENT_TEXT);

  before(async () => {
    instance = await Instance.start({ secretKey: SECRET_KEY });
    await instance.setUp();
    await saveProvider(instance);
  });

  after(() => instance.close());

  it("blanks the Item's entry in the inputs of a Topic overview, of another Item's Related pick and of the weekly disagreement check, and keeps each task, its state and the other Items it read", async () => {
    const itemId = insertedXItem(instance, STATUS);
    const value = valueOf(STATUS);

    await storedForVerification(instance, itemId, STATUS, value, {
      judged: allJudged(value),
      digest: JSON.stringify(WITHDRAWN_DIGEST),
    });
    await until(
      `Item ${String(itemId)} has a Digest`,
      () => instance.detail(itemId),
      ({ digestTitle }) => digestTitle !== null,
    );
    await paste(instance, "kept", {
      title: KEPT_TITLE,
      topic: WITHDRAWN_DIGEST.topic,
      tags: WITHDRAWN_DIGEST.tags,
    });
    await runWeek(instance);

    const read = await until(
      "an overview, a Related pick of the other Item and the weekly check each read the X Item, and no job runs",
      () => ({
        sent: holding().filter(({ item_id: owner }) => owner !== itemId),
        running: instance.database.rowCount("jobs", "state = 'running'"),
      }),
      ({ sent, running }) => running === 0 && kindsOf(sent).join() === READING_KINDS.join(),
    );

    await appliedUnderLease(instance, [{ id: STATUS, action: "delete" }], Date.now());

    assert.deepEqual(kindsOf(holding()), []);

    assert.deepEqual(
      kept(tasks("instr(inputs, ?) > 0", `{"id":${String(itemId)}}`)),
      kept(read.sent),
    );
  });
});
