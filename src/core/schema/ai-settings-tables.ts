import { sql } from "drizzle-orm";
import { check, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import {
  BindingProviderSchema,
  BotProviderSchema,
  CLI_CHOICES,
  CliProviderSchema,
  EFFORT_PROVIDERS,
  HttpProviderSchema,
  OPTIONAL_KEY_PROVIDERS,
  PROVIDER_IDS,
} from "../contract/provider-families.ts";
import { listed } from "./schema-checks.ts";

const HTTP = sql`(${listed(HttpProviderSchema.options)})`;
const BINDING = sql`(${listed(BindingProviderSchema.options)})`;
const CLI = sql`(${listed(CliProviderSchema.options)})`;
const BOT = sql`(${listed(BotProviderSchema.options)})`;
const CHOICES = sql`(${listed(CLI_CHOICES)})`;
const OPTIONAL_KEY = sql`(${listed(OPTIONAL_KEY_PROVIDERS)})`;
const WITH_EFFORT = sql`(${listed(EFFORT_PROVIDERS)})`;

export const settings = sqliteTable(
  "settings",
  {
    id: integer("id").primaryKey(),
    provider: text("provider", { enum: PROVIDER_IDS }).notNull(),
    baseUrl: text("base_url"),
    model: text("model"),
    sealedKey: text("sealed_key"),
    effort: text("effort"),
    cliChoice: text("cli_choice", { enum: CLI_CHOICES }),
  },
  (table) => [
    check("settings_is_one_row", sql`${table.id} = 1`),
    check(
      "settings_http_columns",
      sql`${table.provider} not in ${HTTP} or (${table.baseUrl} is not null and ${table.model} is not null and ${table.cliChoice} is null and (${table.sealedKey} is not null or ${table.provider} in ${OPTIONAL_KEY}))`,
    ),
    check(
      "settings_binding_columns",
      sql`${table.provider} not in ${BINDING} or (${table.baseUrl} is null and ${table.sealedKey} is null and ${table.model} is not null and ${table.effort} is null and ${table.cliChoice} is null)`,
    ),
    check(
      "settings_cli_columns",
      sql`${table.provider} not in ${CLI} or (${table.baseUrl} is null and ${table.sealedKey} is null and ${table.cliChoice} is not null and ${table.cliChoice} in ${CHOICES} and ((${table.cliChoice} = 'custom' and (${table.model} is not null or ${table.effort} is not null)) or (${table.cliChoice} <> 'custom' and ${table.model} is null and ${table.effort} is null)))`,
    ),
    check(
      "settings_bot_columns",
      sql`${table.provider} not in ${BOT} or (${table.baseUrl} is null and ${table.model} is null and ${table.sealedKey} is null and ${table.effort} is null and ${table.cliChoice} is null)`,
    ),
    check(
      "settings_no_empty_text",
      sql`(${table.model} is null or ${table.model} <> '') and (${table.sealedKey} is null or ${table.sealedKey} <> '') and (${table.effort} is null or ${table.effort} <> '')`,
    ),
    check(
      "settings_effort_provider",
      sql`${table.effort} is null or ${table.provider} in ${WITH_EFFORT}`,
    ),
  ],
);

export const aiSettingsRevision = sqliteTable(
  "ai_settings_revision",
  {
    id: integer("id").primaryKey().notNull(),
    revision: integer("revision").notNull().default(0),
  },
  (table) => [
    check("ai_settings_revision_is_one_row", sql`${table.id} = 1`),
    check("ai_settings_revision_not_negative", sql`${table.revision} >= 0`),
  ],
);
