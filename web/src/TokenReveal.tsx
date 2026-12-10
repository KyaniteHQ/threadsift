import { useId } from "react";

import type { Scope } from "../../src/core/contract/agent-token-contract.ts";
import { SETTINGS } from "./access-text.ts";
import { CopyableSecret } from "./CopyableSecret.tsx";
import { filled } from "./filled.ts";
import { scopeList } from "./ScopePicker.tsx";

export function TokenReveal({
  name,
  value,
  scopes,
  done,
}: Readonly<{ name: string; value: string; scopes?: readonly Scope[]; done: () => void }>) {
  const titleId = useId();
  const noteId = useId();

  return (
    <section className="reveal" aria-labelledby={titleId}>
      <h3 id={titleId} className="reveal-title">
        {filled(SETTINGS.revealTitleNamed, { name })}
      </h3>
      {scopes === undefined ? null : (
        <p>{filled(SETTINGS.scopesMeta, { scopes: scopeList(scopes) })}</p>
      )}
      <p id={noteId}>{SETTINGS.revealPaste}</p>
      <CopyableSecret
        value={value}
        label={SETTINGS.tokenValue}
        helpId={noteId}
        copyError={SETTINGS.copyFailed}
        focus
      />
      <button type="button" className="btn btn-block" onClick={done}>
        {SETTINGS.done}
      </button>
    </section>
  );
}
