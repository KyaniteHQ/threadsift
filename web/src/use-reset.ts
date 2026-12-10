import { useCallback, useContext, useEffect, useRef, useState } from "react";
import type { RefObject, SubmitEvent } from "react";

import type { RefusalCode, ResetWay } from "../../src/core/contract/access-contract.ts";
import { resetOwnerKey } from "./access-api.ts";
import { RESET } from "./access-text.ts";
import { FieldVoiceContext } from "./field-voice-context.ts";
import { useNavigate } from "./navigate-context.ts";
import { forgetResetCodes, replaceResetCode, savedResetCode } from "./reset-code-memory.ts";
import { LIBRARY_PATH } from "./routing.ts";
import { useField, useFocusOnMount, useSubmit } from "./use-form.ts";
import type { FieldState } from "./use-form.ts";
import { useLogWrite } from "./use-log-write.ts";
import type { LogWrite } from "./use-log-write.ts";

const SECRET_WAIT_MS = 30_000;
const SECRET_RETRY_MS = 1500;

const NOT_YET: ReadonlySet<string> = new Set<RefusalCode | "failed">([
  "wrong-reset-code",
  "reset-missing",
]);

type Failure = RefusalCode | "failed";

function messageOf(way: ResetWay, kind: Failure): string {
  if (kind === "reset-short") return RESET.short;

  if (way === "log") {
    if (kind === "reset-used") return RESET.usedLog;

    return NOT_YET.has(kind) ? RESET.codeWrongLog : RESET.failed;
  }

  if (kind === "reset-used") return RESET.usedAutomatic;

  if (!NOT_YET.has(kind)) return RESET.failed;

  return way === "secret" ? RESET.notYetSecret : RESET.notYetEnvironment;
}

function pause(ms: number): Promise<void> {
  return new Promise((resume) => {
    setTimeout(resume, ms);
  });
}

async function resetWhenSaved(
  code: string,
  revokeTokens: boolean,
  waiting: (waiting: boolean) => void,
  stillHere: () => boolean,
  giveUpAt: number | null,
): ReturnType<typeof resetOwnerKey> {
  const result = await resetOwnerKey(code, revokeTokens);

  if (giveUpAt === null || !NOT_YET.has(result.kind) || !stillHere() || Date.now() >= giveUpAt) {
    waiting(false);

    return result;
  }

  waiting(true);
  await pause(SECRET_RETRY_MS);

  return resetWhenSaved(code, revokeTokens, waiting, stillHere, giveUpAt);
}

function useStillHere(): () => boolean {
  const here = useRef(true);

  useEffect(() => {
    here.current = true;

    return () => {
      here.current = false;
    };
  }, []);

  return useCallback(() => here.current, []);
}

type ResetResult = Awaited<ReturnType<typeof resetOwnerKey>>;

function useOutcome(way: ResetWay, code: FieldState, renew: () => void) {
  const [ownerKey, setOwnerKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const settle = useCallback(
    (result: ResetResult) => {
      if (result.kind === "ok") {
        code.clear();
        setOwnerKey(result.ownerKey);
      } else if (result.kind === "no-owner") {
        window.location.replace(LIBRARY_PATH);
      } else if (way === "log") {
        code.fail(messageOf(way, result.kind));
      } else {
        if (result.kind === "reset-used") renew();
        setNotice(messageOf(way, result.kind));
      }
    },
    [code, renew, way],
  );

  return {
    ownerKey,
    notice,
    settle,
    clearNotice: () => {
      setNotice(null);
    },
  };
}

export interface ResetState {
  readonly revokeBox: RefObject<HTMLInputElement | null>;
  readonly code: FieldState;
  readonly resetCode: string | null;
  readonly ownerKey: string | null;
  readonly notice: string | null;
  readonly waiting: boolean;
  readonly busy: boolean;
  readonly onSubmit: (event: SubmitEvent<HTMLFormElement>) => void;
  readonly done: () => void;
  readonly log: LogWrite | null;
  readonly writing: boolean;
  readonly writeFailed: boolean;
  readonly write: () => void;
}

export function useReset(way: ResetWay, signedIn: () => void): ResetState {
  const navigate = useNavigate();
  const revokeBox = useRef<HTMLInputElement>(null);
  const code = useField();
  const [resetCode, setResetCode] = useState(() => (way === "log" ? null : savedResetCode()));
  const [waiting, setWaiting] = useState(false);
  const stillHere = useStillHere();
  const logWrite = useLogWrite(way === "log");
  useFocusOnMount(code.ref, way === "log" && logWrite.log !== null);
  const announce = useContext(FieldVoiceContext)?.announce;
  useEffect(() => {
    if (waiting) announce?.(RESET.secretWaiting);
  }, [announce, waiting]);
  const renew = useCallback(() => {
    setResetCode(replaceResetCode());
  }, []);
  const { ownerKey, notice, settle, clearNotice } = useOutcome(way, code, renew);

  const run = useCallback(async () => {
    code.fail(null);
    clearNotice();
    settle(
      await resetWhenSaved(
        way === "log" ? code.value : (resetCode ?? ""),
        revokeBox.current?.checked === true,
        setWaiting,
        stillHere,
        way === "secret" ? Date.now() + SECRET_WAIT_MS : null,
      ),
    );
  }, [clearNotice, code, resetCode, settle, stillHere, way]);

  const done = useCallback(() => {
    forgetResetCodes();
    navigate(LIBRARY_PATH);
    signedIn();
  }, [navigate, signedIn]);

  return {
    revokeBox,
    code,
    resetCode,
    ownerKey,
    notice,
    waiting,
    done,
    ...logWrite,
    ...useSubmit(run),
  };
}
