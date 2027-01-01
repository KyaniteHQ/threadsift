import { useCallback, useRef } from "react";

import { SETTINGS } from "../base/access-text.ts";
import { useInSetting } from "../base/setting-context.ts";
import { useFocusOnMount } from "../base/use-form.ts";
import { Alert } from "./Alert.tsx";
import { SETTING_BOX } from "./SettingParts.tsx";
import { OUTLINED_BUTTON } from "./SwapButton.tsx";
import { SwapText } from "./SwapText.tsx";
import { useCopyText } from "./use-copy-text.ts";

const SECRET_BOX = `${SETTING_BOX} min-w-0 flex-[1_1_20rem] field-sizing-content resize-none border-solid border-ctl-line py-[calc((var(--form-target)_-_1lh_-_var(--hw)_*_2)_/_2)] font-mono text-label text-text break-all phone:py-s2 phone:text-code`;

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
  const inSetting = useInSetting();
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
      <div className={inSetting ? "flex flex-wrap items-start gap-s3" : "reveal-row"}>
        <textarea
          ref={field}
          className={inSetting ? SECRET_BOX : "reveal-value"}
          readOnly
          rows={2}
          cols={value.length}
          spellCheck={false}
          value={value}
          aria-label={label}
          aria-describedby={helpId}
          onFocus={select}
        />
        <button
          type="button"
          className={`${inSetting ? OUTLINED_BUTTON : "btn"} swap`}
          onClick={copy}
        >
          <SwapText first={SETTINGS.copy} second={SETTINGS.copied} swapped={copied} />
        </button>
      </div>
      <output className="vh">{announcement}</output>
      <Alert text={failed ? copyError : null} />
    </>
  );
}
