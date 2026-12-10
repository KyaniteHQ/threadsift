import { useCallback, useId } from "react";

import { SCOPES } from "../../src/core/contract/agent-token-contract.ts";
import type { Scope } from "../../src/core/contract/agent-token-contract.ts";
import { SETTINGS } from "./access-text.ts";
import { AssertiveNote } from "./Alert.tsx";
import { CheckOption } from "./CheckOption.tsx";

export const SCOPE_LABELS = {
  read: SETTINGS.scopeRead,
  add: SETTINGS.scopeAdd,
  digest: SETTINGS.scopeDigest,
  delete: SETTINGS.scopeDelete,
  reddit: SETTINGS.scopeReddit,
} as const satisfies Readonly<Record<Scope, string>>;

export function scopeList(scopes: ReadonlyArray<Scope>): string {
  return scopes.map((scope) => SCOPE_LABELS[scope]).join(", ");
}

const SCOPE_HINTS = {
  read: SETTINGS.scopeHintRead,
  add: SETTINGS.scopeHintAdd,
  digest: SETTINGS.scopeHintDigest,
  delete: SETTINGS.scopeHintDelete,
  reddit: SETTINGS.scopeHintReddit,
} as const satisfies Readonly<Record<Scope, string>>;

function ScopeOption({
  scope,
  checked,
  toggle,
}: Readonly<{ scope: Scope; checked: boolean; toggle: (scope: Scope) => void }>) {
  const change = useCallback(() => {
    toggle(scope);
  }, [toggle, scope]);

  return (
    <li className="tok-scope">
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

  return (
    <div className="fld">
      <fieldset className="tok-scopes" aria-describedby={error === null ? undefined : errorId}>
        <legend className="label">{SETTINGS.scopesLabel}</legend>
        <ul role="list">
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
      <AssertiveNote id={errorId} className="fld-err">
        {error}
      </AssertiveNote>
    </div>
  );
}
