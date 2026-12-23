import type { SettingId } from "./address.ts";

export const SETTINGS_PAGE = {
  title: "Settings",
  show: "Show",
  about: "About {name}",
  keyReady: "Your new owner key is ready",
  keyUnconfirmed: "The new owner key was not confirmed",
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

interface SettingGroup {
  readonly name: string;
  readonly ids: ReadonlyArray<SettingId>;
}

export const SETTING_GROUPS: ReadonlyArray<SettingGroup> = [
  { name: "AI", ids: ["ai", "grok-bot", "threadsift-bot"] },
  { name: "Sources", ids: ["x-posts", "reddit", "github"] },
  { name: "Copies", ids: ["obsidian", "backup"] },
  { name: "Access", ids: ["owner-key", "tokens"] },
];
