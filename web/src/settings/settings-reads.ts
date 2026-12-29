import { settled } from "../base/loaded.ts";
import type { Loaded } from "../base/loaded.ts";
import { fetchTokens } from "../data/access-api.ts";
import { fetchAiSettings } from "../data/ai-api.ts";
import { fetchRedditAccount } from "../data/reddit-account-api.ts";
import { fetchGrokBotSettings } from "../grok-bot/grok-bot-api.ts";
import { fetchBotUpdate } from "./bot-update-api.ts";
import { fetchDailyCopy } from "./daily-copy-api.ts";
import { fetchExportStatus } from "./export-api.ts";
import { fetchGithubSettings } from "./github-api.ts";
import { fetchObsidian } from "./obsidian-api.ts";
import { fetchRedditSettings } from "./reddit-api.ts";
import type { SettingsViews } from "./settings-load-types.ts";
import { fetchXSettings } from "./x-api.ts";

type SettingsReads = {
  readonly [Key in keyof SettingsViews]: (signal: AbortSignal) => Promise<SettingsViews[Key]>;
};

const SETTINGS_READS: SettingsReads = {
  ai: fetchAiSettings,
  backup: fetchExportStatus,
  botUpdate: fetchBotUpdate,
  dailyCopy: fetchDailyCopy,
  github: fetchGithubSettings,
  grokBot: fetchGrokBotSettings,
  obsidian: fetchObsidian,
  reddit: fetchRedditSettings,
  redditAccount: fetchRedditAccount,
  tokens: fetchTokens,
  x: fetchXSettings,
};

export function readSetting<Key extends keyof SettingsViews>(
  key: Key,
  signal: AbortSignal,
): Promise<Loaded<SettingsViews[Key]>> {
  return settled(SETTINGS_READS[key], signal);
}
