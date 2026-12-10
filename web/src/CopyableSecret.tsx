import { useCallback, useRef } from "react";

import { SETTINGS } from "./access-text.ts";
import { Alert } from "./Alert.tsx";
import { useCopyText } from "./use-copy-text.ts";
import { useFocusOnMount } from "./use-form.ts";

export function CopyableSecret({
  value,
  label,
  helpId,
  copyError,
  focus = false,
}: Readonly<{
  value: string;
  label: string;
  helpId: string;
  copyError: string;
  focus?: boolean;
}>) {
  const field = useRef<HTMLTextAreaElement>(null);
  useFocusOnMount(field, focus);

  const select = useCallback(() => {
    field.current?.select();
  }, []);
  const selectAfterFailure = useCallback(() => {
    field.current?.focus();
    select();
  }, [select]);
  const { copied, announcement, failed, copy } = useCopyText(value, selectAfterFailure);

  return (
    <>
      <div className="reveal-row">
        <textarea
          ref={field}
          className="reveal-value"
          readOnly
          rows={2}
          cols={value.length}
          spellCheck={false}
          value={value}
          aria-label={label}
          aria-describedby={helpId}
          onFocus={select}
        />
        <button type="button" className="btn" onClick={copy}>
          {copied ? SETTINGS.copied : SETTINGS.copy}
        </button>
      </div>
      <output className="vh">{announcement}</output>
      <Alert text={failed ? copyError : null} />
    </>
  );
}
