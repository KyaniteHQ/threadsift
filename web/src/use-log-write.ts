import { useCallback, useContext, useState } from "react";

import { LOG_RESET_CODE_LIFETIME_MS } from "../../src/core/contract/access-contract.ts";
import { writeResetCode } from "./access-api.ts";
import { RESET } from "./access-text.ts";
import { FieldVoiceContext } from "./field-voice-context.ts";
import { rememberWrittenResetCode, writtenResetCodeAt } from "./reset-code-memory.ts";
import { useGuard } from "./use-form.ts";

export interface LogWrite {
  readonly issuedAt: number;
  readonly written: boolean;
}

const CLOCK = { timeStyle: "short" } as const;

export function logStatusOf({ issuedAt, written }: Readonly<LogWrite>): string {
  return (written ? RESET.logWritten : RESET.logRecent)
    .replace("{time}", new Date(issuedAt).toLocaleTimeString([], CLOCK))
    .replace(
      "{until}",
      new Date(issuedAt + LOG_RESET_CODE_LIFETIME_MS).toLocaleTimeString([], CLOCK),
    );
}

export function useLogWrite(enabled: boolean) {
  const announce = useContext(FieldVoiceContext)?.announce;
  const [log, setLog] = useState<LogWrite | null>(() => {
    const kept = enabled ? writtenResetCodeAt(Date.now()) : null;

    return kept === null ? null : { issuedAt: kept, written: true };
  });
  const [failed, setFailed] = useState(false);
  const { busy, guard } = useGuard();

  const write = useCallback(() => {
    guard(async () => {
      setFailed(false);
      const result = await writeResetCode();

      if (result.kind === "ok") {
        rememberWrittenResetCode(result.issuedAt);
        setLog({ issuedAt: result.issuedAt, written: result.written });
        announce?.(logStatusOf(result));
      } else {
        setFailed(true);
      }
    });
  }, [announce, guard]);

  return { log, writing: busy, writeFailed: failed, write };
}
