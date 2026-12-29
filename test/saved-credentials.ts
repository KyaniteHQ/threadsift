import type { Json } from "./instance.ts";

export const SEALED_COLUMNS =
  "select tables.name || '.' || columns.name as name from sqlite_schema as tables, pragma_table_info(tables.name) as columns where tables.type = 'table' and columns.name like 'sealed%' order by 1";

interface SavedCredential {
  readonly path: string;
  readonly secret: string;
  readonly settings: Json;
}

const savedAt = (path: string, secret: string, settingsOf: (secret: string) => Json) => ({
  path,
  secret,
  settings: settingsOf(secret),
});

export const SAVED_CREDENTIALS: ReadonlyArray<SavedCredential> = [
  savedAt("/api/settings/ai", "synthetic-model-key", (key) => ({
    provider: "openai-compatible",
    baseUrl: "http://127.0.0.1:9/v1",
    model: "offline",
    key,
  })),
  savedAt("/api/settings/github", "github_pat_synthetic_api", (token) => ({ token })),
  savedAt("/api/settings/grok-bot", "synthetic-bot-key", (key) => ({
    webhookUrl: "https://bot.example.com/hook",
    key,
  })),
  savedAt("/api/settings/obsidian", "github_pat_synthetic_notes", (token) => ({
    mode: "github",
    repository: "owner/notes",
    branch: "main",
    token,
  })),
  savedAt("/api/settings/reddit-account", "synthetic.session.value", (session) => ({ session })),
  savedAt("/api/settings/x-api", "synthetic-x-token", (token) => ({ token })),
];
