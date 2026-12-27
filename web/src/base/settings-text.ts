import type { SettingId } from "./address.ts";

export const SECRET_KEY_MISSING =
  "THREADSIFT_SECRET_KEY is missing, invalid or changed on this instance. Set it in the container environment or as a Worker secret to 32 random bytes (64 hex characters). If keys were already saved with an earlier secret key, restore that key instead. Then reload the page.";

export const SETTINGS_PAGE = {
  title: "Settings",
  show: "Show",
  about: "About {name}",
  keyReady: "Your new owner key is ready",
  keyUnconfirmed: "Couldn’t confirm the new owner key",
  tokenReady: "Your new agent token is ready",
} as const;

export const SETTING_TITLES = {
  look: "Look",
  ai: "AI Provider",
  "grok-bot": "Grok Bot",
  "threadsift-bot": "Threadsift bot",
  "x-posts": "X posts",
  reddit: "Reddit",
  github: "GitHub",
  obsidian: "Obsidian",
  backup: "Backup",
  "owner-key": "Owner key",
  tokens: "Agent tokens",
} as const satisfies Record<SettingId, string>;

export interface SettingGroup {
  readonly name: string;
  readonly ids: ReadonlyArray<SettingId>;
}

export const SETTING_GROUPS: ReadonlyArray<SettingGroup> = [
  { name: "AI", ids: ["ai", "grok-bot", "threadsift-bot"] },
  { name: "Sources", ids: ["x-posts", "reddit", "github"] },
  { name: "Copies", ids: ["obsidian", "backup"] },
  { name: "Access", ids: ["owner-key", "tokens"] },
];
