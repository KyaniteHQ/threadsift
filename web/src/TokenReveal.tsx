import { useId } from "react";

import { SETTINGS } from "./access-text.ts";
import { CopyableSecret } from "./CopyableSecret.tsx";
import { filled } from "./filled.ts";

export function TokenReveal({
  name,
  value,
  done,
}: Readonly<{ name: string; value: string; done: () => void }>) {
  const titleId = useId();
  const noteId = useId();

  return (
    <section className="reveal" aria-labelledby={titleId}>
      <h3 id={titleId} className="reveal-title">
        {filled(SETTINGS.revealTitleNamed, { name })}
      </h3>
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
