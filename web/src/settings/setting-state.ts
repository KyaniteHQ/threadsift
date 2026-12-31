import { LOOK_ROWS } from "../../../design/system/settings-table.ts";
import type { SettingKey, Settings } from "../../../design/system/settings-table.ts";
import type { ConfigHome } from "../../../src/core/contract/access-contract.ts";
import type { Provider } from "../../../src/core/contract/ai-provider-contract.ts";
import { releaseNumber } from "../../../src/core/contract/bot-install-contract.ts";
import type { BotUpdateView } from "../../../src/core/contract/bot-install-contract.ts";
import type { DailyCopy } from "../../../src/core/contract/daily-copy-contract.ts";
import type { ExportStatus } from "../../../src/core/contract/export-contract.ts";
import type { GithubSettingsView } from "../../../src/core/contract/github-contract.ts";
import type { GrokBotView } from "../../../src/core/contract/grok-bot-contract.ts";
import { languageName } from "../../../src/core/contract/reading-language.ts";
import type { RestoreStatus } from "../../../src/core/contract/restore-contract.ts";
import type { XApiSettingsView } from "../../../src/core/contract/x-api-contract.ts";
import { filled } from "../base/filled.ts";
import { plural } from "../base/plural.ts";
import type { AiView } from "../data/ai-api.ts";
import { dailyCopyProblems, lastGoodText } from "./daily-copy-text.ts";
import type { XSectionView } from "./x-api.ts";

export interface SettingState {
  readonly says: string;
  readonly bad: boolean;
}

const good = (says: string): SettingState => ({ says, bad: false });

const bad = (says: string): SettingState => ({ says, bad: true });

export const NOT_LOADED = bad("Couldn’t load");

const KEY_UNREADABLE = bad("Key unreadable");

const LOOK = "{style}, {theme}, {size} text";

function chosen(settings: Settings, key: SettingKey): string {
  const options = LOOK_ROWS.find((row) => row.key === key)?.options ?? [];

  return options.find(({ id }) => id === settings[key])?.label ?? "";
}

export function lookState(settings: Settings): SettingState {
  return good(
    filled(LOOK, {
      style: chosen(settings, "style"),
      theme: chosen(settings, "theme").toLowerCase(),
      size: chosen(settings, "size").toLowerCase(),
    }),
  );
}

const PROVIDER = {
  "claude-code": "Claude Code",
  codex: "Codex",
  "grok-bot": "Grok Bot",
} as const satisfies Record<Provider, string>;

const AI = "{provider}, titles and key points in {language}";

export function aiState({ settings, language }: AiView): SettingState {
  return settings === null
    ? bad("Not set up")
    : good(filled(AI, { provider: PROVIDER[settings.provider], language: languageName(language) }));
}

export function grokBotState({ key }: GrokBotView, update: BotUpdateView | null): SettingState {
  if (key === "unreadable") return KEY_UNREADABLE;

  if (update?.bot.state === "refused") return bad("Update refused");

  if (key !== "saved") return good("Not connected");

  return good(
    update === null || update.bot.state === "unreported"
      ? "Connected"
      : `Connected, release ${String(releaseNumber(update.bot.version))}`,
  );
}

function checkFailure({ scheduled }: XApiSettingsView["check"]): string | null {
  if (scheduled.state !== "failed") return null;

  if (scheduled.reason === "api-key-rejected") return "Token refused";

  return scheduled.reason === "api-out-of-credits" ? "No credit" : "Check failed";
}

const READER = {
  "grok-bot": "Read by Grok Bot",
  "x-api": "Read by the X API",
  none: "Links only",
} as const;

function readerOf({ reader, auto, bot, spend }: XSectionView): keyof typeof READER {
  switch (reader) {
    case "auto":
      return (
        { "bot-ready": "grok-bot", "api-token-saved": "x-api", "no-reader": "none" } as const
      )[auto.because];
    case "grok-bot":
      return bot === "ready" ? "grok-bot" : "none";
    case "x-api":
      return spend.token === "saved" ? "x-api" : "none";
    default:
      return reader satisfies never;
  }
}

export function xState(view: XSectionView): SettingState {
  if (view.spend.token === "unreadable") return KEY_UNREADABLE;

  const failure = checkFailure(view.spend.check);

  return failure === null ? good(READER[readerOf(view)]) : bad(failure);
}

export function githubState({ token }: GithubSettingsView): SettingState {
  if (token === "unreadable") return KEY_UNREADABLE;

  return good(
    token === "saved" ? "Token saved, 5,000 requests an hour" : "No token, 60 requests an hour",
  );
}

export function backupState(
  restore: RestoreStatus | null,
  exported: ExportStatus | null,
  copy: DailyCopy | null,
  now: number,
): SettingState {
  if (restore?.state === "failed" || restore?.state === "cancel-failed") {
    return bad("Restore failed");
  }

  if (restore?.state === "paused") return bad("Restore stopped");

  if (exported?.state === "failed") return bad("Export failed");

  if (dailyCopyProblems(copy).length > 0) return bad("Daily copy problem");

  return exported === null || copy === null ? NOT_LOADED : good(copyText(copy, now));
}

function copyText(copy: DailyCopy, now: number): string {
  return copy.state === "not-set-up" ? "No daily copy" : lastGoodText(copy.lastGood, now);
}

export function ownerKeyState(
  spentResetCodeIn: ConfigHome | null,
  passkeys: number | null,
): SettingState {
  if (spentResetCodeIn !== null) return bad("Reset code still set");

  if (passkeys === null) return NOT_LOADED;

  return good(passkeys === 0 ? "No passkeys" : plural(passkeys, "1 passkey", "{count} passkeys"));
}

export function tokensState(tokens: number): SettingState {
  return good(tokens === 0 ? "No tokens" : plural(tokens, "1 token", "{count} tokens"));
}
