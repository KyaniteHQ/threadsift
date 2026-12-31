import { useCallback } from "react";
import type { RefObject } from "react";

import { focusListStart } from "../base/reveal.ts";
import { SKIP_LABEL } from "../base/text.ts";
import { MAIN_BUTTON_CLASS } from "../kit/button-class.ts";

export function SkipButton({ pane }: Readonly<{ pane: RefObject<HTMLElement | null> }>) {
  const skip = useCallback(() => {
    if (pane.current !== null) {
      focusListStart(pane.current);
    }
  }, [pane]);

  return (
    <button
      type="button"
      className={`${MAIN_BUTTON_CLASS} absolute -top-20 left-2 z-20 focus:top-2`}
      onClick={skip}
    >
      {SKIP_LABEL}
    </button>
  );
}
