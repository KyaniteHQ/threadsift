import { sql } from "drizzle-orm";
import {
  check,
  foreignKey,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";

import { THREAD_SOURCES } from "../contract/item-contract.ts";
import { COMMENT_KINDS } from "../contract/reddit-contract.ts";
import { X_POST_ROLES } from "../contract/x-post-contract.ts";
import { items } from "./item-tables.ts";
import { media } from "./media-tables.ts";
import { listed, literal } from "./schema-checks.ts";

export const threads = sqliteTable(
  "threads",
  {
    itemId: integer("item_id").notNull(),
    source: text("source", { enum: THREAD_SOURCES }).notNull(),
    generation: integer("generation").notNull(),
    reported: integer("reported"),
    archivedAt: integer("archived_at"),
    linkedUrl: text("linked_url"),
    postLink: text("post_link"),
    xApiRead: integer("x_api_read", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.itemId, table.generation] }),
    foreignKey({
      columns: [table.itemId, table.source],
      foreignColumns: [items.id, items.source],
    }).onDelete("cascade"),
    check("threads_source_check", sql`${table.source} in (${listed(THREAD_SOURCES)})`),
    check(
      "threads_reddit_columns",
      sql`${table.source} = ${literal("reddit")} or (${table.linkedUrl} is null and ${table.postLink} is null and ${table.archivedAt} is null)`,
    ),
    check("threads_x_columns", sql`${table.source} = ${literal("x")} or ${table.xApiRead} = 0`),
  ],
);

export const threadComments = sqliteTable(
  "thread_comments",
  {
    itemId: integer("item_id").notNull(),
    source: text("source", { enum: THREAD_SOURCES }).notNull(),
    generation: integer("generation").notNull(),
    position: integer("position").notNull(),
    id: text("id").notNull(),
    parentId: text("parent_id"),
    depth: integer("depth").notNull(),
    kind: text("kind", { enum: COMMENT_KINDS }).notNull(),
    author: text("author"),
    body: text("body"),
    score: integer("score"),
    postedAt: integer("posted_at"),
    eligible: integer("eligible", { mode: "boolean" }).notNull(),
    byAuthor: integer("by_author", { mode: "boolean" }).notNull().default(false),
    kept: integer("kept", { mode: "boolean" }).notNull().default(false),
  },
  (table) => [
    primaryKey({ columns: [table.itemId, table.generation, table.position] }),
    uniqueIndex("thread_comments_id").on(table.itemId, table.generation, table.id),
    foreignKey({
      columns: [table.itemId, table.source],
      foreignColumns: [items.id, items.source],
    }).onDelete("cascade"),
    check("thread_comments_source_check", sql`${table.source} in (${listed(THREAD_SOURCES)})`),
  ],
);

export const xPosts = sqliteTable(
  "x_posts",
  {
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    id: text("id").notNull(),
    role: text("role", { enum: X_POST_ROLES }).notNull(),
    position: integer("position").notNull(),
    author: text("author").notNull(),
    postedAt: integer("posted_at"),
    start: integer("start"),
    length: integer("length"),
  },
  (table) => [
    primaryKey({ columns: [table.itemId, table.id] }),
    check("x_posts_role_check", sql`${table.role} in (${listed(X_POST_ROLES)})`),
    check(
      "x_posts_span",
      sql`${table.start} >= 0 and ${table.length} >= 0 and (${table.length} is null or ${table.start} is not null)`,
    ),
  ],
);

export const xAuthors = sqliteTable(
  "x_authors",
  {
    itemId: integer("item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    handle: text("handle").notNull(),
    displayName: text("display_name"),
    pictureMediaId: integer("picture_media_id").references(() => media.id, {
      onDelete: "set null",
    }),
  },
  (table) => [
    primaryKey({ columns: [table.itemId, table.handle] }),
    index("x_authors_picture").on(table.pictureMediaId),
  ],
);
