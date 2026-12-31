import { sql } from "drizzle-orm";
import { check, customType, integer, sqliteTable, text } from "drizzle-orm/sqlite-core";

import {
  CLI_CHOICES,
  CliProviderSchema,
  GROK_BOT_PROVIDER,
  ProviderSchema,
} from "../contract/ai-provider-contract.ts";
import type { Provider } from "../contract/ai-provider-contract.ts";
import { DEFAULT_READING_LANGUAGE } from "../contract/reading-language.ts";
import type { ReadingLanguage } from "../contract/reading-language.ts";
import { listed } from "./schema-checks.ts";

const CLI = sql`(${listed(CliProviderSchema.options)})`;
const BOT = sql`(${listed([GROK_BOT_PROVIDER])})`;
const CHOICES = sql`(${listed(CLI_CHOICES)})`;

export const settings = sqliteTable(
  "settings",
  {
    id: integer("id").primaryKey(),
    provider: text("provider").$type<Provider>().notNull(),
    model: text("model"),
    effort: text("effort"),
    cliChoice: text("cli_choice", { enum: CLI_CHOICES }),
  },
  (table) => [
    check("settings_is_one_row", sql`${table.id} = 1`),
    check("settings_provider_check", sql`${table.provider} in (${listed(ProviderSchema.options)})`),
    check(
      "settings_cli_columns",
      sql`${table.provider} not in ${CLI} or (${table.cliChoice} is not null and ${table.cliChoice} in ${CHOICES} and ((${table.cliChoice} = 'custom' and (${table.model} is not null or ${table.effort} is not null)) or (${table.cliChoice} <> 'custom' and ${table.model} is null and ${table.effort} is null)))`,
    ),
    check(
      "settings_bot_columns",
      sql`${table.provider} not in ${BOT} or (${table.model} is null and ${table.effort} is null and ${table.cliChoice} is null)`,
    ),
    check(
      "settings_no_empty_text",
      sql`(${table.model} is null or ${table.model} <> '') and (${table.effort} is null or ${table.effort} <> '')`,
    ),
  ],
);

const languageColumn = customType<{ data: ReadingLanguage; driverData: string }>({
  dataType: () => "text constraint ai_settings_language_check check (language glob '[a-z][a-z]')",
});

export const aiSettingsRevision = sqliteTable(
  "ai_settings_revision",
  {
    id: integer("id").primaryKey().notNull(),
    revision: integer("revision").notNull(),
    language: languageColumn("language").notNull().default(DEFAULT_READING_LANGUAGE),
  },
  (table) => [
    check("ai_settings_revision_is_one_row", sql`${table.id} = 1`),
    check("ai_settings_revision_not_negative", sql`${table.revision} >= 0`),
  ],
);
