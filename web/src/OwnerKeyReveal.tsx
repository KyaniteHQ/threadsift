import { useId, useRef } from "react";

import { OWNER_KEY, RESET } from "./access-text.ts";
import { AssertiveNote } from "./Alert.tsx";
import type { Deadline } from "./clock-deadline.ts";
import { CopyableSecret } from "./CopyableSecret.tsx";
import { CountdownLine, KeyNotActivated } from "./Countdown.tsx";
import { UsernameHint } from "./OwnerKeyField.tsx";
import { SwapButton } from "./SwapButton.tsx";
import { useFocusOnMount } from "./use-form.ts";
import { useKeyActivation } from "./use-key-activation.ts";

function NewOwnerKeyFields({ value }: Readonly<{ value: string }>) {
  return (
    <>
      <UsernameHint />
      <input
        type="password"
        className="vh"
        name="new-owner-key"
        autoComplete="new-password"
        tabIndex={-1}
        aria-hidden="true"
        defaultValue={value}
      />
    </>
  );
}

function ShownKey({ value }: Readonly<{ value: string }>) {
  const helpId = useId();

  return (
    <>
      <p id={helpId} className="fld-help">
        {OWNER_KEY.save}
      </p>
      <NewOwnerKeyFields value={value} />
      <CopyableSecret
        value={value}
        label={OWNER_KEY.title}
        helpId={helpId}
        copyError={OWNER_KEY.copyFailed}
      />
    </>
  );
}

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

  if (expiry !== undefined && ending !== null) {
    const shown = { heading: Heading, className, reason: ending, restart: expiry.restart };

    return <KeyNotActivated {...shown} />;
  }

  return (
    <form className="stack" method="post" aria-labelledby={titleId} onSubmit={onSubmit}>
      <Heading id={titleId} ref={heading} tabIndex={-1} className={className}>
        {title}
      </Heading>
      <ShownKey value={value} />
      {blocked ? null : <CountdownLine id={timeId} countdown={countdown} />}
      <AssertiveNote id={errorId} className={error === null ? "vh" : "fld-err"}>
        {error}
      </AssertiveNote>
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
