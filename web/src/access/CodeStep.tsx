import { useCallback, useId } from "react";

import type { SetupCodeProblem } from "../../../src/core/contract/setup-code.ts";
import { SETUP } from "../base/access-text.ts";
import { useField, useFocusOnMount, useSubmit } from "../base/use-form.ts";
import { setUp } from "../data/access-api.ts";
import { DoorTitle } from "../kit/AuthShell.tsx";
import { FORM_CLASS, NOTE_CLASS } from "../kit/form-class.ts";
import { FormField } from "../kit/FormField.tsx";
import { SwapButton } from "../kit/SwapButton.tsx";
import { CodeText } from "./CodeText.tsx";

const CODE_INPUT = {
  name: "setup-code",
  type: "text",
  required: true,
  autoComplete: "one-time-code",
  mono: true,
} as const;

export function CodeStep({
  created,
  unavailable,
  exists,
}: Readonly<{
  created: (key: string) => void;
  unavailable: (reason: SetupCodeProblem) => void;
  exists: () => void;
}>) {
  const titleId = useId();
  const code = useField();
  useFocusOnMount(code.ref);

  const run = useCallback(async () => {
    code.fail(null);
    const result = await setUp(code.value);

    if (result.kind === "ok") {
      created(result.ownerKey);
    } else if (result.kind === "owner-exists") {
      exists();
    } else if (result.kind === "setup-missing") {
      unavailable("missing");
    } else if (result.kind === "setup-short") {
      unavailable("short");
    } else {
      code.fail(result.kind === "wrong-setup-code" ? SETUP.codeWrong : SETUP.failed);
    }
  }, [code, created, exists, unavailable]);
  const { busy, onSubmit } = useSubmit(run);

  return (
    <form className={FORM_CLASS} method="post" aria-labelledby={titleId} onSubmit={onSubmit}>
      <DoorTitle id={titleId}>{SETUP.codeTitle}</DoorTitle>
      <p className={NOTE_CLASS}>
        <CodeText text={SETUP.codeWhereContainer} />
      </p>
      <p className={NOTE_CLASS}>
        <CodeText text={SETUP.codeWhereWorker} />
      </p>
      <FormField field={code} label={SETUP.codeLabel} kind={CODE_INPUT} />
      <SwapButton label={SETUP.create} busyLabel={SETUP.creating} busy={busy} />
    </form>
  );
}
