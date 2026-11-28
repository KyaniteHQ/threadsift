import { useCallback, useId, useRef } from "react";

import { SETTINGS } from "./access-text.ts";
import { Alert } from "./Alert.tsx";
import { filled } from "./filled.ts";
import { useCopyText } from "./use-copy-text.ts";
import { useFocusOnMount } from "./use-form.ts";

const TOKEN_ROWS = 2;

function useCopy(value: string) {
  const field = useRef<HTMLTextAreaElement>(null);

  useFocusOnMount(field);

  const select = useCallback(() => {
    field.current?.focus();
    field.current?.select();
  }, []);

  const selectValue = useCallback(() => {
    field.current?.select();
  }, []);

  return { field, selectValue, ...useCopyText(value, select) };
}

export function TokenReveal({
  name,
  value,
  done,
}: Readonly<{ name: string; value: string; done: () => void }>) {
  const { field, copied, announcement, failed, copy, selectValue } = useCopy(value);
  const titleId = useId();
  const noteId = useId();

  return (
    <section className="reveal" aria-labelledby={titleId}>
      <h3 id={titleId} className="reveal-title">
        {filled(SETTINGS.revealTitleNamed, { name })}
      </h3>
      <p id={noteId}>{SETTINGS.revealPaste}</p>
      <div className="reveal-row">
        <textarea
          ref={field}
          className="reveal-value"
          readOnly
          rows={TOKEN_ROWS}
          cols={value.length}
          spellCheck={false}
          value={value}
          aria-label={SETTINGS.tokenValue}
          aria-describedby={noteId}
          onFocus={selectValue}
        />
        <button type="button" className="btn" onClick={copy}>
          {copied ? SETTINGS.copied : SETTINGS.copy}
        </button>
      </div>
      <output className="vh">{announcement}</output>
      <Alert text={failed ? SETTINGS.copyFailed : null} />
      <button type="button" className="btn btn-block" onClick={done}>
        {SETTINGS.done}
      </button>
    </section>
  );
}
