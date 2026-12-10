import { useCallback, useContext, useEffect, useRef, useState } from "react";

import type { ConfigHome } from "../../src/core/contract/access-contract.ts";
import { RESET } from "./access-text.ts";
import { FieldVoiceContext } from "./field-voice-context.ts";
import { replaceResetCode, savedResetCode } from "./reset-code-memory.ts";
import { configuredFailureText } from "./reset-messages.ts";
import { resetWhenSaved } from "./reset-retry.ts";
import { LIBRARY_PATH } from "./routing.ts";
import { useField, useSubmit } from "./use-form.ts";
import type { FieldState } from "./use-form.ts";
import { useTicket } from "./use-ticket.ts";

export type ConfiguredAttempt =
  | { readonly kind: "idle"; readonly notice: string | null }
  | { readonly kind: "sending" }
  | { readonly kind: "waiting" };

const IDLE: ConfiguredAttempt = { kind: "idle", notice: null };

interface Source {
  readonly own: FieldState;
  readonly ownCode: boolean;
  readonly generated: string;
  readonly renew: () => void;
}

function useSource() {
  const own = useField();
  const [ownCode, setOwnCode] = useState(false);
  const [generated, setGenerated] = useState(savedResetCode);
  const renew = useCallback(() => {
    setGenerated(replaceResetCode());
  }, []);
  const toggle = useCallback(() => {
    own.fail(null);
    setOwnCode((was) => !was);
  }, [own]);

  return { own, ownCode, generated, renew, toggle };
}

function useRun(
  way: ConfigHome,
  issued: (ownerKey: string) => void,
  source: Readonly<Source>,
  setAttempt: (attempt: ConfiguredAttempt) => void,
) {
  const ticket = useTicket();
  const revokeBox = useRef<HTMLInputElement>(null);
  const { own, ownCode, generated, renew } = source;

  const run = useCallback(async () => {
    const signal = ticket.take();
    own.fail(null);
    setAttempt({ kind: "sending" });
    const result = await resetWhenSaved({
      code: ownCode ? own.value : generated,
      revokeTokens: revokeBox.current?.checked === true,
      signal,
      patient: way === "secret",
      waiting: () => {
        setAttempt({ kind: "waiting" });
      },
    });

    if (result === "stopped" || signal.aborted) return;

    if (result.kind === "ok") {
      own.clear();
      issued(result.ownerKey);
      return;
    }

    if (result.kind === "no-owner") {
      window.location.replace(LIBRARY_PATH);
      return;
    }

    const message = configuredFailureText(way, ownCode, result.kind);

    if (result.kind === "reset-used" && !ownCode) renew();
    if (ownCode) own.fail(message);
    setAttempt({ kind: "idle", notice: ownCode ? null : message });
  }, [generated, issued, own, ownCode, renew, setAttempt, ticket, way]);

  return { revokeBox, ...useSubmit(run) };
}

export function useConfiguredReset(way: ConfigHome, issued: (ownerKey: string) => void) {
  const announce = useContext(FieldVoiceContext)?.announce;
  const { toggle, ...source } = useSource();
  const [attempt, setAttempt] = useState<ConfiguredAttempt>(IDLE);
  const submission = useRun(way, issued, source, setAttempt);

  useEffect(() => {
    if (attempt.kind === "waiting") announce?.(RESET.secretWaiting);
  }, [announce, attempt.kind]);

  const toggleOwn = useCallback(() => {
    toggle();
    setAttempt(IDLE);
  }, [toggle]);

  return { ...source, toggleOwn, attempt, ...submission };
}
