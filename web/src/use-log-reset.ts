import { useCallback, useContext, useRef, useState } from "react";

import { resetOwnerKey, writeResetCode } from "./access-api.ts";
import type { ResetCodeAttempt } from "./access-api.ts";
import { CODE_TIME } from "./access-text.ts";
import { FieldVoiceContext } from "./field-voice-context.ts";
import { rememberWrittenResetCode, writtenResetCode } from "./reset-code-memory.ts";
import { logFailureText, logStatusText } from "./reset-messages.ts";
import type { LogStatus } from "./reset-messages.ts";
import { LIBRARY_PATH } from "./routing.ts";
import { timeLeftText } from "./use-countdown.ts";
import { useField, useGuard, useSubmit } from "./use-form.ts";
import { useTicket } from "./use-ticket.ts";

function earlierWrite(): LogStatus | null {
  const kept = writtenResetCode(Date.now());

  return kept === null ? null : { kind: "history", ...kept };
}

function statusOf(result: Readonly<Extract<ResetCodeAttempt, { kind: "ok" }>>): LogStatus {
  const { issuedAt, useWithinMs, nextAt } = result;

  if (issuedAt === null || useWithinMs === null) return { kind: "spent", nextAt };

  const useBy = Date.now() + useWithinMs;
  if (result.written) rememberWrittenResetCode({ issuedAt, useBy });

  return { kind: result.written ? "written" : "recent", issuedAt, useBy };
}

function spokenStatus(status: Readonly<LogStatus>): string {
  const written = logStatusText(status);

  return status.kind === "spent" ? written : `${written} ${timeLeftText(status.useBy, CODE_TIME)}`;
}

export interface LogWrite {
  readonly status: LogStatus | null;
  readonly writing: boolean;
  readonly failed: boolean;
  readonly write: () => void;
  readonly restart: () => void;
}

export function useLogWrite(): LogWrite {
  const announce = useContext(FieldVoiceContext)?.announce;
  const ticket = useTicket();
  const [status, setStatus] = useState<LogStatus | null>(earlierWrite);
  const [failed, setFailed] = useState(false);
  const { busy, guard } = useGuard();

  const write = useCallback(() => {
    guard(async () => {
      const signal = ticket.take();
      setFailed(false);
      const result = await writeResetCode(signal);

      if (signal.aborted) return;

      if (result.kind !== "ok") {
        setFailed(true);
        return;
      }

      const next = statusOf(result);
      setStatus(next);
      announce?.(spokenStatus(next));
    });
  }, [announce, guard, ticket]);

  const restart = useCallback(() => {
    setStatus(null);
    write();
  }, [write]);

  return { status, writing: busy, failed, write, restart };
}

export interface IssuedReset {
  readonly ownerKey: string;
  readonly activateBy: number | null;
  readonly revokeTokens: boolean;
}

export function useLogSubmit(issued: (reset: IssuedReset) => void) {
  const ticket = useTicket();
  const code = useField();
  const revokeBox = useRef<HTMLInputElement>(null);

  const run = useCallback(async () => {
    const signal = ticket.take();
    code.fail(null);
    const revokeTokens = revokeBox.current?.checked === true;
    const result = await resetOwnerKey(code.value.trim(), revokeTokens, signal);

    if (signal.aborted) return;

    if (result.kind === "ok") {
      code.clear();
      issued({ ownerKey: result.ownerKey, activateBy: result.activateBy, revokeTokens });
    } else if (result.kind === "no-owner") {
      window.location.replace(LIBRARY_PATH);
    } else {
      code.fail(logFailureText(result.kind));
    }
  }, [code, issued, ticket]);

  return { code, revokeBox, ...useSubmit(run) };
}
