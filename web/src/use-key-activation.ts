import { useCallback, useState } from "react";

import { KEY_TIME, OWNER_KEY, RESET } from "./access-text.ts";
import { useAnnounceWhile } from "./field-voice-context.ts";
import { activateWhenSaved } from "./reset-retry.ts";
import { useCountdown } from "./use-countdown.ts";
import { useSubmit } from "./use-form.ts";
import { useTicket } from "./use-ticket.ts";

type ActivationFailure = "retry" | "changed" | "expired";

function failureOf(kind: string): ActivationFailure {
  if (kind === "reset-expired") return "expired";

  return kind === "owner-key-changed" ? "changed" : "retry";
}

function errorOf(failure: ActivationFailure | null, late: boolean): string | null {
  if (failure === null) return null;

  if (failure !== "retry") return OWNER_KEY.activationChanged;

  return late ? OWNER_KEY.activationUnconfirmed : OWNER_KEY.activationFailed;
}

export function useKeyActivation({
  value,
  done,
  patient,
  activateBy,
}: Readonly<{
  value: string;
  done: () => void;
  patient: boolean;
  activateBy: number | null;
}>) {
  const ticket = useTicket();
  const [failure, setFailure] = useState<ActivationFailure | null>(null);
  const [waiting, setWaiting] = useState(false);
  const activate = useCallback(async () => {
    const signal = ticket.take();
    setFailure(null);
    setWaiting(false);
    const result = await activateWhenSaved({
      key: value,
      signal,
      patient,
      waiting: () => {
        setWaiting(true);
      },
    });

    if (result === "stopped" || signal.aborted) return;

    setWaiting(false);

    if (result.kind === "ok") {
      done();
      return;
    }

    setFailure(failureOf(result.kind));
  }, [done, patient, ticket, value]);
  const blocked = failure === "changed" || failure === "expired";
  const submission = useSubmit(activate, blocked);
  const countdown = useCountdown(activateBy, KEY_TIME);
  const late = countdown?.phase === "ended";
  const ranOut = failure === "expired" || (late && failure === null && !submission.busy);

  useAnnounceWhile(waiting, RESET.secretWaiting);

  return { ...submission, countdown, ranOut, blocked, error: errorOf(failure, late), waiting };
}
