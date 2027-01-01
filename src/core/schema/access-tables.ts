import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import { jsonArray, listed } from "./schema-checks.ts";

const OWNER_KEY_FLOWS = ["setup", "reset", "change"] as const;

export const owner = sqliteTable(
  "owner",
  {
    id: integer("id").primaryKey(),
    keyDigest: text("key_digest").notNull(),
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

export const RENAMED_TALLY = "library-renamed";

export const sessions = sqliteTable("sessions", {
  digest: text("digest").primaryKey(),
  expiresAt: integer("expires_at").notNull(),
});

export const spentResetCodes = sqliteTable("spent_reset_codes", {
  digest: text("digest").primaryKey(),
});

export const pendingOwnerKeys = sqliteTable(
  "pending_owner_keys",
  {
    flow: text("flow", { enum: OWNER_KEY_FLOWS }).primaryKey(),
    keyDigest: text("key_digest").notNull().unique(),
    proofDigest: text("proof_digest").notNull(),
    revokeTokens: integer("revoke_tokens", { mode: "boolean" }).notNull(),
  },
  (table) => [
    check("pending_owner_key_flow", sql`${table.flow} in (${listed(OWNER_KEY_FLOWS)})`),
    check(
      "pending_owner_key_revoke",
      sql`${table.revokeTokens} in (0, 1) and (${table.flow} = 'reset' or ${table.revokeTokens} = 0)`,
    ),
  ],
);

export const passkeys = sqliteTable(
  "passkeys",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    credentialId: text("credential_id").notNull().unique(),
    publicKey: text("public_key").notNull(),
    counter: integer("counter").notNull(),
    origin: text("origin").notNull(),
    name: text("name").notNull(),
    createdAt: integer("created_at").notNull(),
    aaguid: text("aaguid"),
    transports: text("transports", { mode: "json" }).$type<ReadonlyArray<string>>(),
    deviceType: text("device_type"),
    backedUp: integer("backed_up", { mode: "boolean" }),
    lastUsedAt: integer("last_used_at"),
  },
  (table) => [
    check("passkeys_backed_up_check", sql`${table.backedUp} in (0, 1)`),
    check(
      "passkeys_transports_check",
      sql`${table.transports} is null or ${jsonArray(table.transports)}`,
    ),
  ],
);

export const spentPasskeyChallenges = sqliteTable("spent_passkey_challenges", {
  digest: text("digest").primaryKey(),
  endsAt: integer("ends_at").notNull(),
});

export const agentTokens = sqliteTable("agent_tokens", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  digest: text("digest").notNull().unique(),
  createdAt: integer("created_at").notNull(),
  lastUsedAt: integer("last_used_at"),
  scopes: text("scopes").notNull(),
  dailyBudget: integer("daily_budget"),
  addedDay: integer("added_day"),
  addedCount: integer("added_count").notNull().default(0),
});

export const instanceLook = sqliteTable("instance_look", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export type AgentTokenRow = typeof agentTokens.$inferSelect;
