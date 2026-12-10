import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

export const owner = sqliteTable(
  "owner",
  {
    id: integer("id").primaryKey(),
    keyDigest: text("key_digest"),
    createdAt: integer("created_at").notNull(),
  },
  (table) => [check("owner_is_one_row", sql`${table.id} = 1`)],
);

export const databaseIdentity = sqliteTable(
  "database_identity",
  {
    id: integer("id").primaryKey(),
    value: text("value").notNull(),
  },
  (table) => [check("database_identity_is_one_row", sql`${table.id} = 1`)],
);

export const NEW_DATABASE_IDENTITY = sql<string>`lower(hex(randomblob(16)))`;

export const sessions = sqliteTable("sessions", {
  digest: text("digest").primaryKey(),
  expiresAt: integer("expires_at").notNull(),
});

export const spentResetCodes = sqliteTable("spent_reset_codes", {
  digest: text("digest").primaryKey(),
  spentAt: integer("spent_at").notNull(),
});

export const agentTokens = sqliteTable("agent_tokens", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  digest: text("digest").notNull().unique(),
  createdAt: integer("created_at").notNull(),
  lastUsedAt: integer("last_used_at"),
  scopes: text("scopes").notNull(),
  dailyBudget: integer("daily_budget"),
});

export const instanceLook = sqliteTable("instance_look", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export type AgentTokenRow = typeof agentTokens.$inferSelect;
