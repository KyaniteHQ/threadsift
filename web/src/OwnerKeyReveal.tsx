import { useCallback, useId, useRef, useState } from "react";

import { OWNER_KEY, RESET } from "./access-text.ts";
import { AssertiveNote } from "./Alert.tsx";
import { CopyableSecret } from "./CopyableSecret.tsx";
import { useAnnounceWhile } from "./field-voice-context.ts";
import { UsernameHint } from "./OwnerKeyField.tsx";
import { activateWhenSaved } from "./reset-retry.ts";
import { SwapButton } from "./SwapButton.tsx";
import { useFocusOnMount, useSubmit } from "./use-form.ts";
import { useTicket } from "./use-ticket.ts";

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

type RevealProps = Readonly<{
  value: string;
  title: string;
  label: string;
  heading: "h1" | "h3";
  className: string;
  done: () => void;
  patient?: boolean;
}>;

function useKeyActivation(value: string, done: () => void, patient: boolean) {
  const ticket = useTicket();
  const [failure, setFailure] = useState<"retry" | "changed" | null>(null);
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

    setFailure(result.kind === "owner-key-changed" ? "changed" : "retry");
  }, [done, patient, ticket, value]);
  const blocked = failure === "changed";
  const error = blocked
    ? OWNER_KEY.activationChanged
    : failure === "retry"
      ? OWNER_KEY.activationFailed
      : null;

  useAnnounceWhile(waiting, RESET.secretWaiting);

  return { ...useSubmit(activate, blocked), blocked, error, waiting };
}

export function OwnerKeyReveal({
  value,
  title,
  label,
  heading: Heading,
  className,
  done,
  patient = false,
}: RevealProps) {
  const titleId = useId();
  const helpId = useId();
  const errorId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusOnMount(heading);
  const { busy, blocked, onSubmit, error, waiting } = useKeyActivation(value, done, patient);

  return (
    <form className="stack" method="post" aria-labelledby={titleId} onSubmit={onSubmit}>
      <Heading id={titleId} ref={heading} tabIndex={-1} className={className}>
        {title}
      </Heading>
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
      <AssertiveNote id={errorId} className={error === null ? "vh" : "fld-err"}>
        {error}
      </AssertiveNote>
      <SwapButton
        label={label}
        busyLabel={waiting ? RESET.secretWaiting : OWNER_KEY.activating}
        busy={busy}
        blocked={blocked}
        describedBy={error === null ? undefined : errorId}
      />
    </form>
  );
}
