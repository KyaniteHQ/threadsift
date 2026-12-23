import { useEffect, useRef } from "react";
import type { RefObject } from "react";

import type { Attention } from "./ItemRow.tsx";
import { drawnRows } from "./list-state.ts";
import type { ListState } from "./list-state.ts";
import type { Reading } from "./reading-order.ts";

const PASTE_FIELD = ".paste-row input";

export type Heir = Readonly<{ id: number | null }>;

export function useReturnFocus({
  list,
  openId,
  reading: { start },
  attend,
  pane,
  heirRef,
}: Readonly<{
  list: ListState;
  openId: number | null;
  reading: Reading;
  attend: (attention: Attention) => void;
  pane: RefObject<HTMLElement | null>;
  heirRef: RefObject<Heir | null>;
}>): void {
  const open = useRef({ id: openId, start });

  useEffect(() => {
    const left = open.current;
    open.current = { id: openId, start };

    if (left.id === null || openId !== null) return;

    const deleted = heirRef.current;
    heirRef.current = null;

    const rows = list.status === "ready" ? drawnRows(list) : [];
    const row = [deleted?.id, left.id, left.start]
      .map((id) => rows.find((item) => item.id === id))
      .find((item) => item !== undefined);

    if (row !== undefined) {
      attend({ id: row.id, focus: true });

      return;
    }

    const field = deleted !== null && rows.length === 0 ? PASTE_FIELD : null;
    const target = field === null ? null : document.querySelector<HTMLElement>(field);

    (target ?? pane.current)?.focus({ preventScroll: true });
  }, [attend, heirRef, list, openId, pane, start]);
}
