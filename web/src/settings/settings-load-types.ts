import type { Token } from "../../../src/core/contract/access-wire.ts";
import type { BotUpdateView } from "../../../src/core/contract/bot-install-contract.ts";
import type { DailyCopy } from "../../../src/core/contract/daily-copy-contract.ts";
import type { ExportStatus } from "../../../src/core/contract/export-contract.ts";
import type { GithubSettingsView } from "../../../src/core/contract/github-contract.ts";
import type { GrokBotAddress, GrokBotView } from "../../../src/core/contract/grok-bot-contract.ts";
import type { PasskeyList } from "../../../src/core/contract/passkey-wire.ts";
import type { Loaded } from "../base/loaded.ts";
import type { AiView } from "../data/ai-api.ts";
import type { XSectionView } from "./x-api.ts";

export interface SettingsViews {
  readonly ai: AiView;
  readonly backup: ExportStatus;
  readonly botAddress: GrokBotAddress;
  readonly botUpdate: BotUpdateView;
  readonly dailyCopy: DailyCopy;
  readonly github: GithubSettingsView;
  readonly grokBot: GrokBotView;
  readonly passkeys: PasskeyList;
  readonly tokens: ReadonlyArray<Token>;
  readonly x: XSectionView;
}

export type SettingsLoad = {
  readonly [Key in keyof SettingsViews]?: Loaded<SettingsViews[Key]>;
};
