import { useCallback, useMemo, useRef } from "react";
import type { RefObject } from "react";

import { itemPath } from "../../../src/core/contract/item-path.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import type { Route } from "../base/routing.ts";
import type { ListState } from "../store/list-state.ts";
import type { Attention } from "../store/use-attention.ts";
import { useDeletion } from "../store/use-deletion.ts";
import { useReading } from "../store/use-open-item.ts";
import { useReturnFocus } from "../store/use-return-focus.ts";
import type { Heir } from "../store/use-return-focus.ts";
import { useShell } from "./shell-context.ts";

export interface ReaderControls {
  readonly listed: boolean | null;
  readonly remove: (item: Item) => void;
  readonly announce: (text: string) => void;
  readonly close: () => void;
}

function listedIn(list: Readonly<ListState>, openId: number | null): boolean | null {
  return list.status === "ready" ? list.items.some((item) => item.id === openId) : null;
}

export interface ReaderState {
  readonly open: (id: number) => void;
  readonly controls: ReaderControls;
}

function useControls({
  listed,
  remove,
  close,
}: Readonly<Pick<ReaderControls, "listed" | "remove" | "close">>): ReaderControls {
  const { announce } = useShell();

  return useMemo<ReaderControls>(
    () => ({
      listed,
      remove,
      announce,
      close,
    }),
    [announce, close, listed, remove],
  );
}

export function useReaderControls({
  list,
  route,
  attend,
  pane,
}: Readonly<{
  list: ListState;
  route: Route;
  attend: (attention: Attention) => void;
  pane: RefObject<HTMLElement | null>;
}>): ReaderState {
  const { openId, navigate, leave: close } = route;
  const reading = useReading(route);
  const heirRef = useRef<Heir | null>(null);
  const remove = useDeletion({ list, route, heirRef });
  const controls = useControls({
    listed: listedIn(list, openId),
    remove,
    close,
  });

  const open = useCallback(
    (id: number) => {
      navigate(itemPath(id));
    },
    [navigate],
  );

  const { wanted: focusTaken } = useShell().searchKey;

  useReturnFocus({ list, openId, reading, attend, pane, heirRef, focusTaken });

  return { open, controls };
}
