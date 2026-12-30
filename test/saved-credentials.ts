import type { Json } from "./instance.ts";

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
  savedAt("/api/settings/github", "github_pat_synthetic_api", (token) => ({ token })),
  savedAt("/api/settings/grok-bot", "synthetic-bot-key", (key) => ({
    webhookUrl: "https://bot.example.com/hook",
    key,
  })),
  savedAt("/api/settings/x-api", "synthetic-x-token", (token) => ({ token })),
];
