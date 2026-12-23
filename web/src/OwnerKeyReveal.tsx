import { useId, useRef } from "react";

import { OWNER_KEY, RESET } from "./access-text.ts";
import { Alert } from "./Alert.tsx";
import type { Deadline } from "./clock-deadline.ts";
import { CountdownLine, KeyNotActivated } from "./Countdown.tsx";
import { useInSetting } from "./setting-context.ts";
import { SETTING_REVEAL } from "./SettingParts.tsx";
import { ShownOwnerKey } from "./ShownOwnerKey.tsx";
import { SwapButton } from "./SwapButton.tsx";
import { useFocusOnMount } from "./use-form.ts";
import { useKeyActivation } from "./use-key-activation.ts";

export interface KeyExpiry {
  readonly deadline: Deadline;
  readonly restart: () => void;
}

type RevealProps = Readonly<{
  value: string;
  title: string;
  label: string;
  heading: "h1" | "h3";
  className: string;
  done: () => void;
  patient?: boolean;
  expiry?: KeyExpiry | undefined;
}>;

export function OwnerKeyReveal({
  value,
  title,
  label,
  heading: Heading,
  className,
  done,
  patient = false,
  expiry,
}: RevealProps) {
  const titleId = useId();
  const errorId = useId();
  const timeId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusOnMount(heading);
  const activation = useKeyActivation(value, done, patient, expiry?.deadline ?? null);
  const { busy, blocked, onSubmit, error, waiting, countdown, ending } = activation;
  const inSetting = useInSetting();

  if (expiry !== undefined && ending !== null) {
    const shown = { heading: Heading, className, reason: ending, restart: expiry.restart };

    return <KeyNotActivated {...shown} />;
  }

  return (
    <form
      className={inSetting ? SETTING_REVEAL : "stack"}
      method="post"
      aria-labelledby={titleId}
      onSubmit={onSubmit}
    >
      <Heading id={titleId} ref={heading} tabIndex={-1} className={className}>
        {title}
      </Heading>
      <ShownOwnerKey value={value} />
      {blocked ? null : <CountdownLine id={timeId} countdown={countdown} />}
      <Alert id={errorId} className={error === null ? "vh" : "fld-err"} text={error} />
      <SwapButton
        label={label}
        busyLabel={waiting ? RESET.secretWaiting : OWNER_KEY.activating}
        busy={busy}
        blocked={blocked}
        describedBy={error === null ? (countdown === null ? undefined : timeId) : errorId}
      />
    </form>
  );
}
