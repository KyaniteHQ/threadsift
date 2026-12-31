import { useCallback, useState } from "react";

import { LIBRARY_PATH } from "../base/address.ts";
import { UNKNOWN_DEADLINE, deadlineIn } from "../base/clock-deadline.ts";
import type { Deadline } from "../base/clock-deadline.ts";
import { logFailureText } from "../base/reset-messages.ts";
import type { LogStatus } from "../base/reset-messages.ts";
import { useField, useGuard, useSubmit } from "../base/use-form.ts";
import { useTicket } from "../base/use-ticket.ts";
import { resetWithLogCode, writeResetCode } from "../data/access-api.ts";
import type { ResetCodeAttempt } from "../data/access-api.ts";
import { rememberWrittenResetCode, writtenResetCodeAt } from "./reset-code-memory.ts";

function earlierWrite(): LogStatus | null {
  const issuedAt = writtenResetCodeAt();

  return issuedAt === null ? null : { kind: "history", issuedAt, deadline: UNKNOWN_DEADLINE };
}

function statusOf(result: Readonly<Extract<ResetCodeAttempt, { kind: "ok" }>>): LogStatus {
  if (result.issuedAt === null) return { kind: "spent", nextAt: result.nextAt };

  const { written, issuedAt, useWithinMs } = result;
  if (written) rememberWrittenResetCode(issuedAt);

  return { kind: written ? "written" : "recent", issuedAt, deadline: deadlineIn(useWithinMs) };
}

export interface LogWrite {
  readonly status: LogStatus | null;
  readonly writing: boolean;
  readonly failed: boolean;
  readonly write: () => void;
  readonly restart: () => void;
}

export function useLogWrite(): LogWrite {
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

      setStatus(statusOf(result));
    });
  }, [guard, ticket]);

  const restart = useCallback(() => {
    setStatus(null);
    write();
  }, [write]);

  return { status, writing: busy, failed, write, restart };
}

export interface IssuedReset {
  readonly ownerKey: string;
  readonly deadline: Deadline | null;
  readonly revokeTokens: boolean;
}

export function useLogSubmit(revokedBefore: boolean, issued: (reset: IssuedReset) => void) {
  const ticket = useTicket();
  const code = useField();
  const [revokeTokens, setRevokes] = useState(revokedBefore);

  const run = useCallback(async () => {
    const signal = ticket.take();
    code.fail(null);
    const result = await resetWithLogCode(code.value.trim(), revokeTokens, signal);

    if (signal.aborted) return;

    if (result.kind === "ok") {
      code.clear();
      const { ownerKey, activateWithinMs } = result;
      const deadline = activateWithinMs === null ? null : deadlineIn(activateWithinMs);
      issued({ ownerKey, deadline, revokeTokens });
    } else if (result.kind === "no-owner") {
      window.location.replace(LIBRARY_PATH);
    } else {
      code.fail(logFailureText(result.kind));
    }
  }, [code, issued, revokeTokens, ticket]);

  return { code, revokes: revokeTokens, setRevokes, ...useSubmit(run) };
}
