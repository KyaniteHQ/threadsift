import { useCallback, useId } from "react";

import type { SetupCodeProblem } from "../../src/core/contract/setup-code.ts";
import { setUp } from "./access-api.ts";
import { SETUP } from "./access-text.ts";
import { CodeText } from "./CodeText.tsx";
import { FormField } from "./FormField.tsx";
import { SwapButton } from "./SwapButton.tsx";
import { useField, useFocusOnMount, useSubmit } from "./use-form.ts";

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
    <form className="stack" method="post" aria-labelledby={titleId} onSubmit={onSubmit}>
      <h1 id={titleId} className="auth-title">
        {SETUP.codeTitle}
      </h1>
      <div className="help-pair">
        <p className="fld-help">
          <CodeText text={SETUP.codeWhereContainer} />
        </p>
        <p className="fld-help">
          <CodeText text={SETUP.codeWhereWorker} />
        </p>
      </div>
      <FormField field={code} label={SETUP.codeLabel} kind={CODE_INPUT} />
      <SwapButton label={SETUP.create} busyLabel={SETUP.creating} busy={busy} />
    </form>
  );
}
