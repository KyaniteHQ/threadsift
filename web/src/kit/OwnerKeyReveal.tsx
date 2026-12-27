import { useId, useRef } from "react";
import type { ComponentProps } from "react";

import { OWNER_KEY, RESET } from "../base/access-text.ts";
import type { Deadline } from "../base/clock-deadline.ts";
import { useInSetting } from "../base/setting-context.ts";
import { useFocusOnMount } from "../base/use-form.ts";
import { ActivateKey } from "./ActivateKey.tsx";
import { Alert } from "./Alert.tsx";
import { CountdownLine, KeyNotActivated } from "./Countdown.tsx";
import { SETTING_REVEAL } from "./SettingParts.tsx";
import { ShownOwnerKey } from "./ShownOwnerKey.tsx";
import { useKeyActivation } from "./use-key-activation.ts";

export interface KeyExpiry {
  readonly deadline: Deadline;
  readonly restart: () => void;
}

type RevealProps = Readonly<{
  value: string;
  title: string;
  label: string;
  heading: ComponentProps<typeof KeyNotActivated>["heading"];
  className: string;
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
  heading: Heading,
  className,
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
      <ActivateKey
        label={label}
        busyLabel={waiting ? RESET.secretWaiting : OWNER_KEY.activating}
        busy={busy}
        blocked={blocked}
        saved={saved}
        setSaved={setSaved}
        describedBy={error === null ? (countdown === null ? undefined : timeId) : errorId}
      />
    </form>
  );
}
