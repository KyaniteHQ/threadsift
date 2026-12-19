import { z } from "zod";

import { catalogKey } from "../src/core/contract/catalog-key.ts";
import { DIGEST_TAGS_MAX, SHORT_TEXT_MAX } from "../src/core/contract/digest-text.ts";
import type { RestoreRefusal } from "../src/core/contract/restore-contract.ts";
import { recordLines, withRecordLines, zipOf } from "./zip-fixtures.ts";
import type { Entries } from "./zip-fixtures.ts";

const RowSchema = z.record(z.string(), z.unknown());

const firstRow = (entries: Entries, table: string) =>
  RowSchema.parse(JSON.parse(recordLines(entries, table)[0] ?? "{}"));

const withStaleKey = (entries: Entries, table: string) =>
  withRecordLines(entries, table, ([first = "", ...rest]) => {
    const row = RowSchema.parse(JSON.parse(first));

    return [JSON.stringify({ ...row, key: `stale-${String(row["key"])}` }), ...rest];
  });

const withStalePin = (entries: Entries) =>
  withRecordLines(entries, "pins", (lines) => [
    ...lines,
    JSON.stringify({
      id: 1,
      kind: "tag-merge",
      from_key: "ferry",
      from_name: "Ferries",
      into_tag_id: firstRow(entries, "tags")["id"],
      into_topic_id: null,
      created_at: 1,
    }),
  ]);

const withLines = (entries: Entries, table: string, ...rows: ReadonlyArray<object>) =>
  withRecordLines(entries, table, (lines) => [...lines, ...rows.map((row) => JSON.stringify(row))]);

const disagreementPin = (
  entries: Entries,
  reason: string,
  [low, high]: readonly [number, number],
) =>
  withLines(entries, "disagreement_pins", {
    id: 1,
    low_item_id: low,
    high_item_id: high,
    low_digest: 1,
    high_digest: 2,
    reason,
    created_at: 1,
  });

const withChangedFirst = (entries: Entries, table: string, change: object) =>
  withRecordLines(entries, table, ([first = "{}", ...rest]) => [
    JSON.stringify({ ...RowSchema.parse(JSON.parse(first)), ...change }),
    ...rest,
  ]);

const withSelfMerge = (entries: Entries) => {
  const tag = firstRow(entries, "tags")["id"];
  const proposed = withLines(entries, "proposals", {
    id: 1,
    kind: "tag-merge",
    reason: "They name the same thing.",
    state: "open",
    created_at: 1,
  });

  return withLines(proposed, "tag_merge_proposals", {
    proposal_id: 1,
    kind: "tag-merge",
    from_tag_id: tag,
    into_tag_id: tag,
  });
};

const withExtraTags = (entries: Entries, count: number) => {
  const names = Array.from({ length: count }, (_, at) => `Extra ${String(at)}`);
  const tags = names.map((name, at) => ({ id: 9001 + at, key: catalogKey(name), name }));
  const item = firstRow(entries, "items")["id"];

  return withLines(
    withLines(entries, "tags", ...tags),
    "item_tags",
    ...tags.map(({ id }) => ({ item_id: item, tag_id: id })),
  );
};

const CONSTRAINT_VARIANTS: ReadonlyArray<
  readonly [RestoreRefusal, string, (entries: Entries) => Uint8Array]
> = [
  [
    "format",
    "an author picture that is a video",
    (entries) =>
      zipOf(
        withLines(entries, "media", {
          id: 1,
          item_id: firstRow(entries, "items")["id"],
          kind: "video",
          role: "author-picture",
          source_url: "https://video.test/clip.mp4",
          final_url: null,
          position: 0,
          outcome: "linked",
          reason: null,
          file_key: null,
          content_type: null,
          size: null,
          alt: "",
          width: null,
          height: null,
        }),
      ),
  ],
  [
    "format",
    "a merge Pin of a Tag that names no Tag",
    (entries) =>
      zipOf(
        withLines(entries, "pins", {
          id: 1,
          kind: "tag-merge",
          from_key: "ferries",
          from_name: "Ferries",
          into_tag_id: null,
          into_topic_id: null,
          created_at: 1,
        }),
      ),
  ],
  ["format", "a merge Proposal of a Tag with itself", (entries) => zipOf(withSelfMerge(entries))],
  [
    "format",
    "an attached Highlight with no place",
    (entries) =>
      zipOf(withChangedFirst(entries, "highlights", { status: "attached", start: null })),
  ],
  [
    "format",
    "a Related Item that is the Item itself",
    (entries) => {
      const item = firstRow(entries, "items")["id"];

      return zipOf(
        withLines(entries, "related_items", {
          item_id: item,
          related_id: item,
          position: 0,
          reason: "It is the same Item.",
        }),
      );
    },
  ],
  [
    "format",
    "a Log entry of a first Digest that holds a Vault path",
    (entries) =>
      zipOf(
        withLines(entries, "log_entries", {
          id: 9000,
          at: 1,
          action: "ingest",
          title: "A title",
          path: "items/a-title.md",
          topic: null,
          tags: null,
          added: null,
          removed: null,
          picks: null,
          item_id: null,
          topic_id: null,
          merged_from: null,
          merged_into: null,
          moved: null,
        }),
      ),
  ],
];

export const CATALOG_VARIANTS: ReadonlyArray<
  readonly [RestoreRefusal, string, (entries: Entries) => Uint8Array]
> = [
  [
    "format",
    "a Topic whose key is not the key of its name",
    (entries) => zipOf(withStaleKey(entries, "topics")),
  ],
  [
    "format",
    "a Tag whose key is not the key of its name",
    (entries) => zipOf(withStaleKey(entries, "tags")),
  ],
  [
    "format",
    "a Tag whose name is longer than a Digest's Tags allow",
    (entries) => {
      const name = "a".repeat(SHORT_TEXT_MAX + 1);

      return zipOf(withChangedFirst(entries, "tags", { name, key: catalogKey(name) }));
    },
  ],
  [
    "format",
    "an Item with more Tags than a Digest sets",
    (entries) => zipOf(withExtraTags(entries, DIGEST_TAGS_MAX + 1)),
  ],
  [
    "format",
    "a merge Pin whose key is not the key of its name",
    (entries) => zipOf(withStalePin(entries)),
  ],
  [
    "format",
    "a disagreement Pin whose Items are not in order",
    (entries) => zipOf(disagreementPin(entries, "They disagree.", [2, 1])),
  ],
  [
    "format",
    "a disagreement Pin with an empty reason",
    (entries) => zipOf(disagreementPin(entries, "", [1, 2])),
  ],
  [
    "format",
    "a Declined pair whose Tags are not in order",
    (entries) => {
      const tag = firstRow(entries, "tags")["id"];

      return zipOf(withLines(entries, "declined_tag_pairs", { low_id: tag, high_id: tag }));
    },
  ],
  [
    "format",
    "a rejected merge Proposal with no reason",
    (entries) =>
      zipOf(
        withLines(entries, "proposals", {
          id: 1,
          kind: "tag-merge",
          reason: null,
          state: "rejected",
          created_at: 1,
        }),
      ),
  ],
  [
    "format",
    "a Digest whose id is below 1",
    (entries) =>
      zipOf(
        withRecordLines(entries, "digests", ([first = "", ...rest]) => [
          JSON.stringify({ ...RowSchema.parse(JSON.parse(first)), id: -5 }),
          ...rest,
        ]),
      ),
  ],
  ...CONSTRAINT_VARIANTS,
];

const withQuotedPost = (entries: Entries, author: string) =>
  withRecordLines(entries, "x_posts", (lines) => [
    ...lines,
    JSON.stringify({
      item_id: firstRow(entries, "items")["id"],
      id: "1000000000000000777",
      role: "quoted",
      position: 1,
      author,
      posted_at: null,
      start: 0,
      length: 1,
    }),
  ]);

export const X_POST_VARIANTS: typeof CATALOG_VARIANTS = [
  [
    "format",
    "a quoted X post that has a place in the post text and no handle",
    (entries) => zipOf(withQuotedPost(entries, "")),
  ],
];
