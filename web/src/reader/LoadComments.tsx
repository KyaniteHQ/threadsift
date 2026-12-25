import { useCallback } from "react";
import type { MouseEvent } from "react";
import { flushSync } from "react-dom";

import { LOAD_MORE } from "../base/text.ts";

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
    <button className="btn" type="button" onClick={open}>
      {LOAD_MORE}
    </button>
  );
}
