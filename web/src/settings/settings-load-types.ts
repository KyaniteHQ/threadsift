import type { Token } from "../../../src/core/contract/access-wire.ts";
import type { BotUpdateView } from "../../../src/core/contract/bot-install-contract.ts";
import type { DailyCopy } from "../../../src/core/contract/daily-copy-contract.ts";
import type { ExportStatus } from "../../../src/core/contract/export-contract.ts";
import type { GithubSettingsView } from "../../../src/core/contract/github-contract.ts";
import type { GrokBotView } from "../../../src/core/contract/grok-bot-contract.ts";
import type { RedditAccountView } from "../../../src/core/contract/reddit-account-contract.ts";
import type { RedditSettings } from "../../../src/core/contract/reddit-contract.ts";
import type { VaultView } from "../../../src/core/contract/vault-contract.ts";
import type { Loaded } from "../base/loaded.ts";
import type { AiView } from "../data/ai-api.ts";
import type { XSectionView } from "./x-api.ts";

export interface SettingsViews {
  readonly ai: AiView;
  readonly backup: ExportStatus;
  readonly botUpdate: BotUpdateView;
  readonly dailyCopy: DailyCopy;
  readonly github: GithubSettingsView;
  readonly grokBot: GrokBotView;
  readonly obsidian: VaultView;
  readonly reddit: RedditSettings;
  readonly redditAccount: RedditAccountView;
  readonly tokens: ReadonlyArray<Token>;
  readonly x: XSectionView;
}

export type SettingsLoad = {
  readonly [Key in keyof SettingsViews]?: Loaded<SettingsViews[Key]>;
};
