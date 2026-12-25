import { useCallback, useRef, useState } from "react";

import type { ConfigHome } from "../../../src/core/contract/access-contract.ts";
import { RESET } from "../base/access-text.ts";
import { LIBRARY_PATH } from "../base/address.ts";
import { useAnnounceWhile } from "../base/field-voice-context.ts";
import { configuredFailureText } from "../base/reset-messages.ts";
import { useField, useSubmit } from "../base/use-form.ts";
import type { FieldState } from "../base/use-form.ts";
import { useTicket } from "../base/use-ticket.ts";
import { resetWhenSaved } from "../data/reset-retry.ts";
import { replaceResetCode, savedResetCode } from "./reset-code-memory.ts";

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
  const { toggle, ...source } = useSource();
  const [attempt, setAttempt] = useState<ConfiguredAttempt>(IDLE);
  const submission = useRun(way, issued, source, setAttempt);

  useAnnounceWhile(attempt.kind === "waiting", RESET.secretWaiting);

  const toggleOwn = useCallback(() => {
    toggle();
    setAttempt(IDLE);
  }, [toggle]);

  return { ...source, toggleOwn, attempt, ...submission };
}
