import { useCallback, useRef } from "react";

import { SETTINGS } from "./access-text.ts";
import { Alert } from "./Alert.tsx";
import { useInSetting } from "./setting-context.ts";
import { SETTING_BOX } from "./SettingParts.tsx";
import { OUTLINED_BUTTON } from "./SwapButton.tsx";
import { useCopyText } from "./use-copy-text.ts";
import { useFocusOnMount } from "./use-form.ts";

const SECRET_BOX = `${SETTING_BOX} h-target w-full resize-none border-solid border-ctl-line py-[calc((var(--target)_-_1lh_-_var(--hw)_*_2)_/_2)] font-mono text-label text-text break-all phone:h-auto phone:py-s2 phone:text-code`;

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
      <div className={inSetting ? "flex flex-col items-start gap-s3" : "reveal-row"}>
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
        <button type="button" className={inSetting ? OUTLINED_BUTTON : "btn"} onClick={copy}>
          {copied ? SETTINGS.copied : SETTINGS.copy}
        </button>
      </div>
      <output className="vh">{announcement}</output>
      <Alert text={failed ? copyError : null} />
    </>
  );
}
