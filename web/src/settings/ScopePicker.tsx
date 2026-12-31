import { useCallback, useId } from "react";

import { SCOPES } from "../../../src/core/contract/agent-token-contract.ts";
import type { Scope } from "../../../src/core/contract/agent-token-contract.ts";
import { SETTINGS } from "../base/access-text.ts";
import { SCOPE_LABELS } from "../base/scope-text.ts";
import { Alert } from "../kit/Alert.tsx";
import { CheckOption } from "../kit/CheckOption.tsx";
import { LABEL_CLASS } from "../kit/field-class.ts";
import { HelpTip } from "../kit/HelpTip.tsx";

const SCOPE_HINTS = {
  read: SETTINGS.scopeHintRead,
  add: SETTINGS.scopeHintAdd,
  change: SETTINGS.scopeHintChange,
  delete: SETTINGS.scopeHintDelete,
} as const satisfies Readonly<Record<Scope, string>>;

const ALL_HINTS = SCOPES.map((scope) => `${SCOPE_LABELS[scope]}: ${SCOPE_HINTS[scope]}`).join(" ");

function ScopeOption({
  scope,
  checked,
  toggle,
}: Readonly<{ scope: Scope; checked: boolean; toggle: (scope: Scope) => void }>) {
  const change = useCallback(() => {
    toggle(scope);
  }, [toggle, scope]);

  return (
    <li>
      <CheckOption
        label={SCOPE_LABELS[scope]}
        hint={SCOPE_HINTS[scope]}
        checked={checked}
        onChange={change}
        name="token-scope"
        value={scope}
      />
    </li>
  );
}

export function ScopePicker({
  selected,
  toggle,
  error,
}: Readonly<{
  selected: ReadonlyArray<Scope>;
  toggle: (scope: Scope) => void;
  error: string | null;
}>) {
  const errorId = useId();
  const nameId = useId();

  return (
    <div>
      <div className="flex min-h-11 items-center">
        <span id={nameId} className={LABEL_CLASS}>
          {SETTINGS.scopesLabel}
        </span>
        <HelpTip name={SETTINGS.scopesLabel} text={ALL_HINTS} />
      </div>
      <fieldset aria-labelledby={nameId} aria-describedby={error === null ? undefined : errorId}>
        <ul role="list" className="flex flex-wrap gap-x-5">
          {SCOPES.map((scope) => (
            <ScopeOption
              key={scope}
              scope={scope}
              checked={selected.includes(scope)}
              toggle={toggle}
            />
          ))}
        </ul>
      </fieldset>
      <Alert id={errorId} text={error} />
    </div>
  );
}
