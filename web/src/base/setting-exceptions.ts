import type { ConfigHome } from "../../../src/core/contract/access-contract.ts";
import type { AiSettingsView } from "../../../src/core/contract/ai-settings-contract.ts";
import type { BotUpdateView } from "../../../src/core/contract/bot-install-contract.ts";
import type { ExportStatus } from "../../../src/core/contract/export-contract.ts";
import type { GithubSettingsView } from "../../../src/core/contract/github-contract.ts";
import type { GrokBotView } from "../../../src/core/contract/grok-bot-contract.ts";
import type { RedditAccountView } from "../../../src/core/contract/reddit-account-contract.ts";
import type { RestoreStatus } from "../../../src/core/contract/restore-contract.ts";
import type { VaultView } from "../../../src/core/contract/vault-contract.ts";
import type { XApiSettingsView } from "../../../src/core/contract/x-api-contract.ts";

const EXCEPTION_TEXT = {
  keyUnreadable: "Key unreadable",
  notSetUp: "Not set up",
  tokenRefused: "Token refused",
  noCredit: "No credit",
  checkFailed: "Check failed",
  updateRefused: "Update refused",
  sessionUnreadable: "Session unreadable",
  sessionExpired: "Session expired",
  resetCodeSet: "Reset code still set",
  filesSkipped: "Files skipped",
  restoreFailed: "Restore failed",
  restoreStopped: "Restore stopped",
  exportFailed: "Export failed",
  dailyCopyProblem: "Daily copy problem",
} as const;

export type Exception = (typeof EXCEPTION_TEXT)[keyof typeof EXCEPTION_TEXT];

export function aiException({ key, settings }: AiSettingsView): Exception | null {
  if (key === "unreadable") return EXCEPTION_TEXT.keyUnreadable;

  return settings === null ? EXCEPTION_TEXT.notSetUp : null;
}

export function xException({ token, check }: XApiSettingsView): Exception | null {
  if (token === "unreadable") return EXCEPTION_TEXT.keyUnreadable;

  const { state, reason } = check.scheduled;

  if (state !== "failed") return null;

  if (reason === "api-key-rejected") return EXCEPTION_TEXT.tokenRefused;

  return reason === "api-out-of-credits" ? EXCEPTION_TEXT.noCredit : EXCEPTION_TEXT.checkFailed;
}

export function githubException({ token }: GithubSettingsView): Exception | null {
  return token === "unreadable" ? EXCEPTION_TEXT.keyUnreadable : null;
}

export function grokBotException({ key }: GrokBotView): Exception | null {
  return key === "unreadable" ? EXCEPTION_TEXT.keyUnreadable : null;
}

export function botUpdateException({ bot }: BotUpdateView): Exception | null {
  return bot.state === "refused" ? EXCEPTION_TEXT.updateRefused : null;
}

export function redditException({ state }: RedditAccountView): Exception | null {
  if (state === "unreadable") return EXCEPTION_TEXT.sessionUnreadable;

  return state === "expired" ? EXCEPTION_TEXT.sessionExpired : null;
}

export function ownerKeyException(spentResetCodeIn: ConfigHome | null): Exception | null {
  return spentResetCodeIn === null ? null : EXCEPTION_TEXT.resetCodeSet;
}

export function obsidianException(
  { token }: VaultView,
  conflicts: ReadonlyArray<string>,
): Exception | null {
  if (token === "unreadable") return EXCEPTION_TEXT.keyUnreadable;

  return conflicts.length === 0 ? null : EXCEPTION_TEXT.filesSkipped;
}

export function backupException(
  restore: RestoreStatus | null,
  exported: ExportStatus | null,
  copyHasProblem: boolean,
): Exception | null {
  const state = restore?.state;

  if (state === "failed" || state === "cancel-failed") return EXCEPTION_TEXT.restoreFailed;

  if (state === "paused") return EXCEPTION_TEXT.restoreStopped;

  if (exported?.state === "failed") return EXCEPTION_TEXT.exportFailed;

  return copyHasProblem ? EXCEPTION_TEXT.dailyCopyProblem : null;
}
