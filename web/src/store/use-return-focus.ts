import { useEffect, useRef } from "react";
import type { RefObject } from "react";

import { focusItemLink } from "./item-focus.ts";
import { openRows } from "./list-state.ts";
import type { ListState } from "./list-state.ts";
import type { Reading } from "./reading-order.ts";
import type { Attention } from "./use-attention.ts";

const PASTE_FIELD = ".paste-row input";

export type Heir = Readonly<{ id: number | null }>;

export function useReturnFocus({
  list,
  openId,
  reading: { start },
  attend,
  pane,
  heirRef,
  focusTaken,
}: Readonly<{
  list: ListState;
  openId: number | null;
  reading: Reading;
  attend: (attention: Attention) => void;
  pane: RefObject<HTMLElement | null>;
  heirRef: RefObject<Heir | null>;
  focusTaken: boolean;
}>): void {
  const open = useRef({ id: openId, start });

  useEffect(() => {
    const left = open.current;
    open.current = { id: openId, start };

    if (left.id === null || openId !== null) return;

    const deleted = heirRef.current;
    heirRef.current = null;

    if (focusTaken) return;

    const rows = list.status === "ready" ? openRows(list) : [];

    for (const id of [deleted?.id ?? null, left.id, left.start]) {
      if (id === null) continue;

      if (rows.some((item) => item.id === id)) {
        attend({ id, focus: true });

        return;
      }

      if (focusItemLink(pane, id)) return;
    }

    const fields =
      deleted !== null && rows.length === 0
        ? Array.from(document.querySelectorAll<HTMLElement>(PASTE_FIELD))
        : [];

    (fields.find((field) => field.checkVisibility()) ?? pane.current)?.focus({
      preventScroll: true,
    });
  }, [attend, heirRef, list, openId, pane, focusTaken, start]);
}
