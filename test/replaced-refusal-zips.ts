import assert from "node:assert/strict";
import type { TestContext } from "node:test";

import { z } from "zod";

import { ManifestSchema } from "../src/features/export/core/export-format.ts";
import type { Replaced } from "../src/features/export/core/export-format.ts";
import { downloadedManifest, downloadedZip, readyExport } from "./export-restore-fixtures.ts";
import { AHEAD_MS, ahead, postTextKey, savedFileItem } from "./file-store-fixtures.ts";
import type { Instance } from "./instance.ts";
import { TaskSchema, refusedExport } from "./job-fixtures.ts";
import type { Pair, Refusals } from "./job-fixtures.ts";
import { replacedOf, restoredCopy } from "./replaced-restore-fixtures.ts";
import { withReplaced } from "./replaced-zip-fixtures.ts";
import {
  TEXT,
  entriesOf,
  manifestOf,
  recordLines,
  rootOf,
  withEntry,
  withManifest,
  withRecordLines,
} from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

const RowSchema = z.record(z.string(), z.unknown());

const HUGE = 2 ** 40;

function withChangedReplaced(entries: Entries, change: (replaced: Replaced) => Replaced): Entries {
  const [line = "{}"] = recordLines(entries, "items");
  const id = Number(RowSchema.parse(JSON.parse(line))["id"]);

  return withManifest(withReplaced(entries, [{ id, attempt: 1 }]), (manifest) => {
    const read = ManifestSchema.parse(manifest);

    assert.ok(read.format === 2, "the zip is of format 2");

    return { ...manifest, replaced: change(read.replaced) };
  });
}

export const withHugeRecordFiles = (entries: Entries) =>
  withChangedReplaced(entries, (replaced) => ({
    ...replaced,
    records: replaced.records.map((record) => Object.assign({}, record, { files: HUGE })),
  }));

export function withUnreadTaskPage(entries: Entries): Entries {
  let page = 0;
  const changed = withChangedReplaced(entries, (replaced) => {
    const first = HUGE * 2;

    page = replaced.tasks.length + 1;

    return {
      ...replaced,
      tasks: [...replaced.tasks, { first, last: first + HUGE, count: HUGE, kept: HUGE }],
    };
  });

  return withEntry(
    changed,
    `${rootOf(changed)}again/tasks.${String(page)}.json`,
    TEXT.encode("[]"),
  );
}

export const withLongKeys = (entries: Entries) =>
  withChangedReplaced(
    withRecordLines(entries, "items", (lines) =>
      lines.map((line) => {
        const row = RowSchema.parse(JSON.parse(line));
        const post_text_key = `items/${String(row["id"])}/post-1-${"7".repeat(300)}.md`;

        return JSON.stringify(
          Object.assign(row, { post_text: null, post_text_key, article_words: null }),
        );
      }),
    ),
    (replaced) => replaced,
  );

export function withLongAlternative(entries: Entries): Entries {
  const [, line = "{}"] = recordLines(entries, "items");
  const id = Number(RowSchema.parse(JSON.parse(line))["id"]);
  const changed = withChangedReplaced(
    withRecordLines(entries, "items", (lines) =>
      lines.map((held) =>
        held === line
          ? JSON.stringify(
              Object.assign(RowSchema.parse(JSON.parse(held)), {
                post_text: null,
                post_text_key: postTextKey(id),
                article_words: null,
              }),
            )
          : held,
      ),
    ),
    (replaced) => replaced,
  );

  return withEntry(
    changed,
    `${rootOf(changed)}items/${String(id)}/post-1-${"7".repeat(300)}.md`,
    TEXT.encode("An alternative text."),
  );
}

export async function refusedOnSharedTask(
  t: TestContext,
  instance: Instance,
  refusals: Refusals,
  { itemId, otherId }: Pair,
): Promise<void> {
  const files = instance.core.files;
  const get = files.get.bind(files);
  let deleted = false;

  instance.database.exec(
    "update digests set task_id = (select task_id from digests where item_id = ?) where item_id = ?",
    itemId,
    otherId,
  );

  const mocked = t.mock.method(files, "get", async (name: string) => {
    const body = await get(name);

    if (name === postTextKey(itemId) && !deleted) {
      deleted = true;
      assert.equal((await instance.send("DELETE", `/api/items/${String(otherId)}`)).status, 204);
    }

    return body;
  });

  ahead(instance, [itemId]);

  try {
    await refusedExport(instance, refusals, { itemId, reason: "task-shared" });
  } finally {
    mocked.mock.restore();
    ahead(instance, [itemId], -AHEAD_MS);
  }
}

export async function refusedOnTaskId(
  instance: Instance,
  refusals: Refusals,
  { itemId }: Pair,
): Promise<void> {
  const [held] = instance.database.rows(
    TaskSchema,
    "select task_id from digests where item_id = ?",
    itemId,
  );

  const taskless = await savedFileItem(instance);

  assert.ok(held !== undefined, "the Item holds a Digest");
  instance.database.exec("delete from digests where item_id = ?", taskless);
  instance.database.exec(
    "insert into ai_tasks (id, kind, inputs, input_revision, executor, provider, model, attempts, deadline, state, result, item_id) select 0, kind, inputs, input_revision, executor, provider, model, attempts, deadline, state, result, item_id from ai_tasks where id = ?",
    held.task_id,
  );
  instance.database.exec("update digests set task_id = 0 where item_id = ?", itemId);
  assert.equal((await downloadedManifest(instance, (await readyExport(instance)).id)).format, 1);
  ahead(instance, [taskless]);
  const entries = await entriesOf(await downloadedZip(instance, (await readyExport(instance)).id));
  ahead(instance, [taskless], -AHEAD_MS);
  assert.ok(replacedOf(entries, taskless).entry !== undefined, "the Item with no Digest is in");
  await restoredCopy(entries, (_, status) => {
    assert.equal(status.state, "done", JSON.stringify(status));
  });
  ahead(instance, [itemId]);
  await refusedExport(instance, refusals, { itemId, reason: "task-id" });
  ahead(instance, [itemId], -AHEAD_MS);
  instance.database.exec("update digests set task_id = ? where item_id = ?", held.task_id, itemId);
  instance.database.exec("delete from ai_tasks where id = 0");
}

const LONG_NAME = "9".repeat(250);

const PostTextSchema = z.object({
  post_text: z.string().nullable(),
  post_text_key: z.string().nullable(),
});

export async function refusedOnFileKey(
  instance: Instance,
  refusals: Refusals,
  { itemId, otherId }: Pair,
): Promise<void> {
  const image = (at: number) => `items/${String(otherId)}/img-1-${String(at)}-${LONG_NAME}.png`;
  const [held] = instance.database.rows(
    PostTextSchema,
    "select post_text, post_text_key from items where id = ?",
    otherId,
  );

  instance.database.exec(
    "insert into media (item_id, kind, source_url, position, outcome, reason, file_key) values (?, 'image', ?, 98, 'failed', 'too-large', ?)",
    otherId,
    `https://example.com/${image(0)}`,
    image(0),
  );
  instance.database.exec(
    "insert into media (item_id, kind, source_url, position, outcome, file_key, content_type, size) values (?, 'image', ?, 99, 'stored', ?, 'image/png', 1)",
    otherId,
    `https://example.com/${image(1)}`,
    image(1),
  );
  instance.database.exec(
    "update items set post_text = null, post_text_key = ? where id = ?",
    `items/${String(otherId)}/post-1-${LONG_NAME}.md`,
    otherId,
  );

  try {
    const ready = await downloadedZip(instance, (await readyExport(instance)).id);
    const entries = await entriesOf(ready);
    const media = recordLines(entries, "media");

    assert.deepEqual(
      [
        manifestOf(entries).format,
        [...entries.keys()].filter((name) => name.includes(LONG_NAME)),
        [0, 1].map((at) => media.some((line) => line.includes(image(at)))),
      ],
      [1, [], [true, true]],
    );
    ahead(instance, [itemId, otherId]);
    await refusedExport(instance, refusals, { itemId: otherId, reason: "file-key" });
  } finally {
    ahead(instance, [itemId, otherId], -AHEAD_MS);
    instance.database.exec("delete from media where item_id = ? and position in (98, 99)", otherId);
    instance.database.exec(
      "update items set post_text = ?, post_text_key = ? where id = ?",
      held?.post_text ?? null,
      held?.post_text_key ?? null,
      otherId,
    );
  }
}
