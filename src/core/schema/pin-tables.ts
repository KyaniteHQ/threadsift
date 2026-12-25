import { sql } from "drizzle-orm";
import { check, index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core";

import type { DigestId } from "../contract/digest-schema.ts";
import { MERGE_KINDS } from "../contract/proposal-contract.ts";
import { tags, topics } from "./catalog-tables.ts";
import { items } from "./item-tables.ts";
import { listed, subjectsForKind } from "./schema-checks.ts";

export const pins = sqliteTable(
  "pins",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    kind: text("kind", { enum: MERGE_KINDS }).notNull(),
    fromKey: text("from_key").notNull(),
    fromName: text("from_name").notNull(),
    intoTagId: integer("into_tag_id").references(() => tags.id),
    intoTopicId: integer("into_topic_id").references(() => topics.id),
    createdAt: integer("created_at").notNull(),
  },
  (table) => {
    const subject = subjectsForKind(table.kind, table, {
      "tag-merge": ["intoTagId"],
      "topic-merge": ["intoTopicId"],
    });

    return [
      check("pins_subject_check", subject),
      check("pins_values_check", sql`${table.kind} in (${listed(MERGE_KINDS)})`),
      uniqueIndex("pins_kind_key").on(table.kind, table.fromKey),
      index("pins_into").on(table.intoTagId),
      index("pins_into_topic").on(table.intoTopicId),
    ];
  },
);

export const disagreementPins = sqliteTable(
  "disagreement_pins",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    lowItemId: integer("low_item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    highItemId: integer("high_item_id")
      .notNull()
      .references(() => items.id, { onDelete: "cascade" }),
    lowDigest: integer("low_digest").$type<DigestId>().notNull(),
    highDigest: integer("high_digest").$type<DigestId>().notNull(),
    reason: text("reason").notNull(),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [
    check("disagreement_pins_order", sql`${table.lowItemId} < ${table.highItemId}`),
    check("disagreement_pins_reason", sql`${table.reason} <> ''`),
    uniqueIndex("disagreement_pins_pair").on(table.lowItemId, table.highItemId),
    index("disagreement_pins_high").on(table.highItemId),
  ],
);
