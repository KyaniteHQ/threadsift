import { fetchTokens } from "../data/access-api.ts";
import { fetchAiSettings } from "../data/ai-api.ts";
import { fetchRedditAccount } from "../data/reddit-account-api.ts";
import { fetchBotUpdate } from "./bot-update-api.ts";
import { fetchExportStatus } from "./export-api.ts";
import { fetchGithubSettings } from "./github-api.ts";
import { fetchGrokBotSettings } from "./grok-bot-api.ts";
import { fetchObsidian } from "./obsidian-api.ts";
import { fetchRedditSettings } from "./reddit-api.ts";
import type { Loaded, SettingsViews } from "./settings-load-types.ts";
import { fetchXSettings } from "./x-api.ts";

export async function settled<View>(
  load: (signal: AbortSignal) => Promise<View>,
  signal: AbortSignal,
): Promise<Loaded<View>> {
  try {
    return { kind: "ready", view: await load(signal) };
  } catch {
    return { kind: "failed" };
  }
}

type SettingsReads = {
  readonly [Key in keyof SettingsViews]: (signal: AbortSignal) => Promise<SettingsViews[Key]>;
};

const SETTINGS_READS: SettingsReads = {
  ai: fetchAiSettings,
  backup: fetchExportStatus,
  botUpdate: fetchBotUpdate,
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
