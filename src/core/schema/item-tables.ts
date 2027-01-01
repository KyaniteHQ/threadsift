import { sql } from "drizzle-orm";
import {
  check,
  customType,
  index,
  integer,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { DIGEST_FAILURES } from "../contract/digest-failure.ts";
import { FETCH_RESULTS } from "../contract/fetch-results.ts";
import { FAILURE_REASONS, KINDS, SOURCES, SOURCE_OF_KIND } from "../contract/item-contract.ts";
import { X_READ_NOTES } from "../contract/x-read-note.ts";
import { tags, topics } from "./catalog-tables.ts";
import { caseOf, jsonArray, listed } from "./schema-checks.ts";

const digestMarkerColumn = customType<{
  data: (typeof DIGEST_FAILURES)[number];
  driverData: string;
}>({
  dataType: () =>
    `text constraint items_digest_marker_check check (digest_marker is null or digest_marker in (${DIGEST_FAILURES.map((failure) => `'${failure}'`).join(", ")}))`,
});

export const items = sqliteTable(
  "items",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    source: text("source", { enum: SOURCES }).notNull(),
    kind: text("kind", { enum: KINDS }).notNull(),
    normalizedUrl: text("normalized_url").notNull().unique(),
    originalUrl: text("original_url").notNull(),
    savedAt: integer("saved_at").notNull(),
    title: text("title"),
    author: text("author"),
    community: text("community"),
    postText: text("post_text"),
    postTextKey: text("post_text_key"),
    postedAt: integer("posted_at"),
    fetchedAt: integer("fetched_at"),
    topicId: integer("topic_id").references(() => topics.id),
    generation: integer("generation").notNull().default(0),
    digestMarker: digestMarkerColumn("digest_marker"),
    opened: integer("opened", { mode: "boolean" }).notNull().default(false),
    reason: text("reason", { enum: FAILURE_REASONS }),
    fetch: text("fetch_result", { enum: FETCH_RESULTS }),
    xNote: text("x_note", { enum: X_READ_NOTES }),
    addedByToken: integer("added_by_token"),
  },
  (table) => [
    check("items_opened_check", sql`${table.opened} in (0, 1)`),
    check("items_post_text_check", sql`${table.postText} is null or ${table.postTextKey} is null`),
    check("items_reason_check", sql`${table.reason} in (${listed(FAILURE_REASONS)})`),
    check(
      "items_source_kind_check",
      sql`${table.source} is (${caseOf(table.kind, SOURCE_OF_KIND)})`,
    ),
    uniqueIndex("items_id_source").on(table.id, table.source),
    index("items_opened_saved_at_id").on(table.opened, table.savedAt, table.id),
    index("items_saved_at_id").on(table.savedAt, table.id),
    index("items_posted_at_id").on(table.postedAt, table.id),
    index("items_topic").on(table.topicId),
    index("items_post_text_key").on(table.postTextKey),
  ],
);

export const githubRepos = sqliteTable(
  "github_repos",
  {
    itemId: integer("item_id")
      .primaryKey()
      .references(() => items.id, { onDelete: "cascade" }),
    description: text("description"),
    stars: integer("stars").notNull(),
    language: text("language"),
    license: text("license"),
    topics: text("topics", { mode: "json" }).$type<ReadonlyArray<string>>().notNull(),
    pushedAt: integer("pushed_at"),
  },
  (table) => [check("github_repos_topics_check", jsonArray(table.topics))],
);

export type ItemRow = typeof items.$inferSelect;

export const itemRevisions = sqliteTable("item_revisions", {
  itemId: integer("item_id")
    .primaryKey()
    .references(() => items.id, { onDelete: "cascade" }),
  revision: integer("revision").notNull().default(0),
});

export const itemTags = sqliteTable(
  "item_tags",
  {
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    tagId: integer("tag_id")
      .notNull()
      .references(() => tags.id),
  },
  (table) => [
    uniqueIndex("item_tags_item_tag").on(table.itemId, table.tagId),
    index("item_tags_tag").on(table.tagId),
  ],
);
