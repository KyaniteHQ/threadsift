import {
  LOG_RESET_CODE_LIFETIME_MS,
  logResetStamp,
} from "../../src/core/contract/access-contract.ts";
import type { ConfigHome, RefusalCode } from "../../src/core/contract/access-contract.ts";
import { RESET } from "./access-text.ts";

export type ResetFailure = RefusalCode | "failed";

export const NOT_YET: ReadonlySet<string> = new Set<ResetFailure>([
  "wrong-reset-code",
  "reset-missing",
]);

export type LogStatus =
  | { readonly kind: "history"; readonly issuedAt: number }
  | { readonly kind: "written"; readonly issuedAt: number }
  | { readonly kind: "recent"; readonly issuedAt: number | null; readonly nextAt: number };

function untilText(template: string, issuedAt: number): string {
  return template
    .replace("{stamp}", logResetStamp(issuedAt))
    .replace("{until}", logResetStamp(issuedAt + LOG_RESET_CODE_LIFETIME_MS));
}

export function logStatusText(status: Readonly<LogStatus>): string {
  switch (status.kind) {
    case "history":
      return RESET.logHistory.replace("{stamp}", logResetStamp(status.issuedAt));
    case "written":
      return untilText(RESET.logWritten, status.issuedAt);
    case "recent":
      return status.issuedAt === null
        ? RESET.logSpent.replace("{next}", logResetStamp(status.nextAt))
        : untilText(RESET.logRecent, status.issuedAt);
    default:
      return status satisfies never;
  }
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
