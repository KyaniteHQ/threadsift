import { useCallback, useId, useRef } from "react";

import { SETTINGS } from "../base/access-text.ts";
import { Alert } from "./Alert.tsx";
import { TEXT_BUTTON_CLASS } from "./button-class.ts";
import { LABEL_CLASS } from "./field-class.ts";
import { HelpTip } from "./HelpTip.tsx";
import { SwapText } from "./SwapText.tsx";
import { useCopyText } from "./use-copy-text.ts";

function selectContents(element: HTMLElement | null): void {
  const selection = globalThis.getSelection();

  if (element !== null) selection?.selectAllChildren(element);
}

export function Copyable({
  label,
  help,
  value,
}: Readonly<{ label: string; help?: string; value: string }>) {
  const id = useId();
  const code = useRef<HTMLElement>(null);

  const select = useCallback(() => {
    selectContents(code.current);
  }, []);

  const { copied, announcement, failed, copy } = useCopyText(value, select);

  return (
    <div className="grid gap-1">
      <div className="flex items-center">
        <p id={`${id}-label`} className={LABEL_CLASS}>
          {label}
        </p>
        {help === undefined ? null : <HelpTip name={label} text={help} />}
      </div>
      <div className="flex items-center rounded-ctl bg-tint ps-3">
        <code ref={code} className="min-w-0 flex-1 py-3 font-code text-meta break-all">
          {value}
        </code>
        <button
          id={`${id}-copy`}
          type="button"
          className={`${TEXT_BUTTON_CLASS} px-4`}
          aria-labelledby={`${id}-copy ${id}-label`}
          onClick={copy}
        >
          <SwapText first={SETTINGS.copy} second={SETTINGS.copied} swapped={copied} />
        </button>
      </div>
      <output className="sr-only">{announcement}</output>
      <Alert text={failed ? SETTINGS.copyFailed : null} />
    </div>
  );
}
