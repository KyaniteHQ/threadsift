import assert from "node:assert/strict";

import { z } from "zod";

import { ManifestSchema } from "../src/features/export/core/export-format.ts";
import type { Replaced } from "../src/features/export/core/export-format.ts";
import { postTextKey } from "./file-store-fixtures.ts";
import { withReplaced } from "./replaced-zip-fixtures.ts";
import {
  TEXT,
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
