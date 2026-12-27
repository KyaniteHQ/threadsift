import { logResetStamp } from "../../../src/core/contract/access-contract.ts";
import type { ConfigHome, RefusalCode } from "../../../src/core/contract/access-contract.ts";
import { RESET } from "./access-text.ts";
import type { Deadline } from "./clock-deadline.ts";
import { filled } from "./filled.ts";

export type ResetFailure = RefusalCode | "failed";

export const NOT_YET: ReadonlySet<string> = new Set<ResetFailure>([
  "wrong-reset-code",
  "reset-missing",
]);

export type LogStatus =
  | {
      readonly kind: "history" | "written" | "recent";
      readonly issuedAt: number;
      readonly deadline: Deadline;
    }
  | { readonly kind: "spent"; readonly nextAt: number };

const CODE_STATUS = {
  history: RESET.logHistory,
  written: RESET.logWritten,
  recent: RESET.logRecent,
} as const;

export function logStatusText(status: Readonly<LogStatus>): string {
  return status.kind === "spent"
    ? filled(RESET.logSpent, { next: logResetStamp(status.nextAt) })
    : filled(CODE_STATUS[status.kind], { stamp: logResetStamp(status.issuedAt) });
}

export function logFailureText(kind: ResetFailure): string {
  if (kind === "reset-short") return RESET.short;

  if (kind === "reset-used") return RESET.usedLog;

  return NOT_YET.has(kind) ? RESET.codeWrongLog : RESET.failed;
}

export function configuredFailureText(
  way: ConfigHome,
  ownCode: boolean,
  kind: ResetFailure,
): string {
  if (kind === "reset-short") return RESET.short;

  if (kind === "reset-used") return ownCode ? RESET.usedOwn : RESET.usedAutomatic;

  if (!NOT_YET.has(kind)) return RESET.failed;

  if (ownCode) return RESET.notYetOwn;

  return way === "secret" ? RESET.notYetSecret : RESET.notYetEnvironment;
}
