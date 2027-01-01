import { useState } from "react";

import { KEY_TIME, OWNER_KEY, RESET } from "../base/access-text.ts";
import type { Deadline } from "../base/clock-deadline.ts";
import { useAnnounceWhile } from "../base/field-voice-context.ts";
import { SETTINGS_PAGE } from "../base/settings-text.ts";
import { useHiddenResult } from "../base/use-hidden-result.ts";
import { useActivation } from "./use-activation.ts";
import type { Activation } from "./use-activation.ts";
import { useCountdown } from "./use-countdown.ts";
import type { Countdown } from "./use-countdown.ts";
import { useSayOnce } from "./use-say-once.ts";
import type { SpokenLine } from "./use-say-once.ts";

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
  const [saved, setSaved] = useState(false);
  const { activation, blocked, onSubmit } = useActivation(value, done, patient, saved);
  const countdown = useCountdown(deadline, KEY_TIME);
  const late = countdown?.phase === "ended";
  const ending = deadline === null ? null : endingOf(activation, late);
  const waiting = activation === "waiting";

  useAnnounceWhile(waiting, RESET.secretWaiting);
  useSayOnce(spokenLines(ending, countdown));
  useHiddenResult(
    blocked || activation === "unconfirmed" ? SETTINGS_PAGE.keyUnconfirmed : SETTINGS_PAGE.keyReady,
  );

  return {
    saved,
    setSaved,
    onSubmit,
    blocked,
    waiting,
    countdown,
    ending,
    busy: waiting || activation === "sending",
    error: errorOf(activation, late),
  };
}
