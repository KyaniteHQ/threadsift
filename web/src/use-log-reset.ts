import { useCallback, useContext, useRef, useState } from "react";

import { resetOwnerKey, writeResetCode } from "./access-api.ts";
import { FieldVoiceContext } from "./field-voice-context.ts";
import { rememberWrittenResetCode, writtenResetCodeAt } from "./reset-code-memory.ts";
import { logFailureText, logStatusText } from "./reset-messages.ts";
import type { LogStatus } from "./reset-messages.ts";
import { LIBRARY_PATH } from "./routing.ts";
import { useField, useGuard, useSubmit } from "./use-form.ts";
import { useTicket } from "./use-ticket.ts";

function earlierWrite(): LogStatus | null {
  const kept = writtenResetCodeAt(Date.now());

  return kept === null ? null : { kind: "history", issuedAt: kept };
}

export interface LogWrite {
  readonly status: LogStatus | null;
  readonly writing: boolean;
  readonly failed: boolean;
  readonly write: () => void;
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

      const next: LogStatus = result.written
        ? { kind: "written", issuedAt: result.issuedAt }
        : { kind: "recent", issuedAt: result.issuedAt, nextAt: result.nextAt };

      if (result.written) rememberWrittenResetCode(result.issuedAt);
      setStatus(next);
      announce?.(logStatusText(next));
    });
  }, [announce, guard, ticket]);

  return { status, writing: busy, failed, write };
}

export function useLogSubmit(issued: (ownerKey: string) => void) {
  const ticket = useTicket();
  const code = useField();
  const revokeBox = useRef<HTMLInputElement>(null);

  const run = useCallback(async () => {
    const signal = ticket.take();
    code.fail(null);
    const result = await resetOwnerKey(code.value, revokeBox.current?.checked === true, signal);

    if (signal.aborted) return;

    if (result.kind === "ok") {
      code.clear();
      issued(result.ownerKey);
    } else if (result.kind === "no-owner") {
      window.location.replace(LIBRARY_PATH);
    } else {
      code.fail(logFailureText(result.kind));
    }
  }, [code, issued, ticket]);

  return { code, revokeBox, ...useSubmit(run) };
}
