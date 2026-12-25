import { useEffect, useState } from "react";
import type { RefObject } from "react";

const ROW = "[data-key]";

function rowIdOf(target: EventTarget | null): number | null {
  const row = target instanceof Element ? target.closest<HTMLElement>(ROW) : null;

  return row === null ? null : Number(row.dataset["key"]);
}

export function useAttendedRow(pane: RefObject<HTMLElement | null>): number | null {
  const [id, setId] = useState<number | null>(null);

  useEffect(() => {
    const stop = new AbortController();
    const { signal } = stop;

    pane.current?.addEventListener(
      "pointerover",
      ({ target, pointerType }) => {
        if (pointerType === "mouse") setId(rowIdOf(target));
      },
      { signal },
    );
    pane.current?.addEventListener(
      "focusin",
      ({ target }) => {
        if (target instanceof Element && target.matches(":focus-visible")) setId(rowIdOf(target));
      },
      { signal },
    );

    return () => {
      stop.abort();
    };
  }, [pane]);

  return id;
}
