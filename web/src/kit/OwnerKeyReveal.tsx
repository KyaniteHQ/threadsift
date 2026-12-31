import { useId, useRef } from "react";

import { OWNER_KEY, RESET } from "../base/access-text.ts";
import type { Deadline } from "../base/clock-deadline.ts";
import { useFocusOnMount } from "../base/use-form.ts";
import { ActivateKey } from "./ActivateKey.tsx";
import { Alert } from "./Alert.tsx";
import { CountdownLine, KeyNotActivated } from "./Countdown.tsx";
import { FORM_CLASS } from "./form-class.ts";
import { RevealTitle } from "./RevealTitle.tsx";
import type { RevealPlace } from "./RevealTitle.tsx";
import { ShownOwnerKey } from "./ShownOwnerKey.tsx";
import { useKeyActivation } from "./use-key-activation.ts";

interface KeyExpiry {
  readonly deadline: Deadline;
  readonly restart: () => void;
}

type RevealProps = Readonly<{
  value: string;
  title: string;
  label: string;
  place: RevealPlace;
  done: () => void;
  patient?: boolean;
  expiry?: KeyExpiry | undefined;
}>;

function useRevealIds() {
  return { titleId: useId(), errorId: useId(), timeId: useId() };
}

export function OwnerKeyReveal({
  value,
  title,
  label,
  place,
  done,
  patient = false,
  expiry,
}: RevealProps) {
  const { titleId, errorId, timeId } = useRevealIds();
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusOnMount(heading);
  const activation = useKeyActivation(value, done, patient, expiry?.deadline ?? null);
  const { busy, blocked, onSubmit, error, waiting, countdown, ending, saved, setSaved } =
    activation;

  if (expiry !== undefined && ending !== null) {
    return <KeyNotActivated reason={ending} restart={expiry.restart} />;
  }

  return (
    <form className={FORM_CLASS} method="post" aria-labelledby={titleId} onSubmit={onSubmit}>
      <RevealTitle place={place} id={titleId} ref={heading}>
        {title}
      </RevealTitle>
      <ShownOwnerKey value={value} />
      {blocked ? null : <CountdownLine id={timeId} countdown={countdown} />}
      <ActivateKey
        label={label}
        busyLabel={waiting ? RESET.secretWaiting : OWNER_KEY.activating}
        busy={busy}
        wide={place === "door"}
        blocked={blocked}
        saved={saved}
        setSaved={setSaved}
        describedBy={error === null ? (countdown === null ? undefined : timeId) : errorId}
      />
      <Alert id={errorId} text={error} />
    </form>
  );
}
