import { useCallback, useState } from "react";

import { KEY_TIME, OWNER_KEY, RESET } from "./access-text.ts";
import type { Deadline } from "./clock-deadline.ts";
import { useAnnounceWhile } from "./field-voice-context.ts";
import { activateWhenSaved } from "./reset-retry.ts";
import { SETTINGS_PAGE } from "./settings-text.ts";
import { useCountdown } from "./use-countdown.ts";
import type { Countdown } from "./use-countdown.ts";
import { useSubmit } from "./use-form.ts";
import { useHiddenResult } from "./use-hidden-result.ts";
import { useSayOnce } from "./use-say-once.ts";
import type { SpokenLine } from "./use-say-once.ts";
import { useTicket } from "./use-ticket.ts";

type Activation = "ready" | "sending" | "waiting" | "unconfirmed" | "changed" | "expired";

function activationAfter(kind: string): Activation {
  if (kind === "reset-expired") return "expired";

  return kind === "owner-key-changed" ? "changed" : "unconfirmed";
}

function useActivation(value: string, done: () => void, patient: boolean) {
  const ticket = useTicket();
  const [activation, setActivation] = useState<Activation>("ready");
  const activate = useCallback(async () => {
    const signal = ticket.take();
    setActivation("sending");
    const result = await activateWhenSaved({
      key: value,
      signal,
      patient,
      waiting: () => {
        setActivation("waiting");
      },
    });

    if (result === "stopped" || signal.aborted) return;

    if (result.kind === "ok") {
      done();
      return;
    }

    setActivation(activationAfter(result.kind));
  }, [done, patient, ticket, value]);
  const blocked = activation === "changed" || activation === "expired";

  return { activation, blocked, onSubmit: useSubmit(activate, blocked).onSubmit };
}

function errorOf(activation: Activation, late: boolean): string | null {
  if (activation === "unconfirmed") {
    return late ? OWNER_KEY.activationUnconfirmed : OWNER_KEY.activationFailed;
  }

  return activation === "changed" || activation === "expired" ? OWNER_KEY.activationChanged : null;
}

function endingOf(activation: Activation, late: boolean): string | null {
  if (activation === "changed") return OWNER_KEY.refused;

  return activation === "expired" || (activation === "ready" && late) ? OWNER_KEY.expired : null;
}

function spokenLines(ending: string | null, countdown: Countdown | null): Array<SpokenLine> {
  if (ending !== null) return [{ event: "ending", text: ending }];

  return countdown?.phase === "warning" || countdown?.phase === "unknown"
    ? [{ event: countdown.phase, text: countdown.text }]
    : [];
}

export function useKeyActivation(
  value: string,
  done: () => void,
  patient: boolean,
  deadline: Deadline | null,
) {
  const { activation, blocked, onSubmit } = useActivation(value, done, patient);
  const countdown = useCountdown(deadline, KEY_TIME);
  const late = countdown?.phase === "ended";
  const ending = deadline === null ? null : endingOf(activation, late);
  const waiting = activation === "waiting";

  useAnnounceWhile(waiting, RESET.secretWaiting);
  useSayOnce(spokenLines(ending, countdown));
  useHiddenResult(
    activation === "unconfirmed" ? SETTINGS_PAGE.keyUnconfirmed : SETTINGS_PAGE.keyReady,
  );

  return {
    onSubmit,
    blocked,
    waiting,
    countdown,
    ending,
    busy: waiting || activation === "sending",
    error: errorOf(activation, late),
  };
}
