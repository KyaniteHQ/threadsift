import { useCallback, useId } from "react";

import { SCOPES } from "../../../src/core/contract/agent-token-contract.ts";
import type { Scope } from "../../../src/core/contract/agent-token-contract.ts";
import { SETTINGS } from "../base/access-text.ts";
import { Alert } from "../kit/Alert.tsx";
import { CheckOption } from "../kit/CheckOption.tsx";
import { NamedPart, SETTING_ERROR, SETTING_NAME } from "../kit/SettingParts.tsx";

const SCOPE_LABELS = {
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
    <div className="fld">
      <NamedPart name={SETTINGS.scopesLabel} help={ALL_HINTS}>
        <span id={nameId} className={SETTING_NAME}>
          {SETTINGS.scopesLabel}
        </span>
      </NamedPart>
      <fieldset
        className="m-0 min-w-0 border-0 p-0"
        aria-labelledby={nameId}
        aria-describedby={error === null ? undefined : errorId}
      >
        <ul role="list" className="m-0 flex list-none flex-wrap gap-x-s5 p-0">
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
      <Alert id={errorId} className={SETTING_ERROR} text={error} />
    </div>
  );
}
