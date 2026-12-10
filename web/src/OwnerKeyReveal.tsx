import { type SubmitEvent, useCallback, useId, useRef } from "react";

import { OWNER_KEY } from "./access-text.ts";
import { CopyableSecret } from "./CopyableSecret.tsx";
import { UsernameHint } from "./OwnerKeyField.tsx";
import { useFocusOnMount } from "./use-form.ts";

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
  done: () => void;
}>;

export function OwnerKeyReveal({ value, title, label, heading: Heading, done }: RevealProps) {
  const titleId = useId();
  const helpId = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  useFocusOnMount(heading);

  const finish = useCallback(
    (event: SubmitEvent<HTMLFormElement>) => {
      event.preventDefault();
      done();
    },
    [done],
  );

  return (
    <form className="stack" method="post" aria-labelledby={titleId} onSubmit={finish}>
      <Heading
        id={titleId}
        ref={heading}
        tabIndex={-1}
        className={Heading === "h1" ? "auth-title" : "reveal-title"}
      >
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
      <button type="submit" className="btn btn-acc">
        {label}
      </button>
    </form>
  );
}
