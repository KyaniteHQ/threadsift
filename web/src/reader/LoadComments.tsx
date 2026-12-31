import { useCallback } from "react";
import type { MouseEvent } from "react";
import { flushSync } from "react-dom";

import { TEXT_BUTTON_CLASS } from "../kit/button-class.ts";
import { MORE_COMMENTS } from "./reader-text.ts";

export function LoadComments({ id, load }: Readonly<{ id: string; load: (id: string) => void }>) {
  const open = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      const row = event.currentTarget.parentElement;
      flushSync(() => {
        load(id);
      });
      row?.focus();
    },
    [id, load],
  );

  return (
    <button className={TEXT_BUTTON_CLASS} type="button" onClick={open}>
      {MORE_COMMENTS}
    </button>
  );
}
