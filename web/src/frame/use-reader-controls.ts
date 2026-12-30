import { useMemo, useRef } from "react";
import type { RefObject } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import type { Route } from "../base/routing.ts";
import type { ListState } from "../store/list-state.ts";
import type { Steps } from "../store/reading-order.ts";
import type { Attention } from "../store/use-attention.ts";
import { useDeletion } from "../store/use-deletion.ts";
import { useNavigation } from "../store/use-navigation.ts";
import { useReading } from "../store/use-open-item.ts";
import { useReturnFocus } from "../store/use-return-focus.ts";
import type { Heir } from "../store/use-return-focus.ts";
import { useShell } from "./shell-context.ts";

export interface ReaderControls {
  readonly listed: boolean | null;
  readonly remove: (item: Item) => void;
  readonly announce: (text: string) => void;
  readonly steps: Readonly<{ previous: boolean; next: boolean }>;
  readonly step: (direction: keyof Steps) => void;
  readonly close: () => void;
}

function listedIn(list: Readonly<ListState>, openId: number | null): boolean | null {
  return list.status === "ready" ? list.items.some((item) => item.id === openId) : null;
}

export interface ReaderState {
  readonly open: (id: number) => void;
  readonly controls: ReaderControls;
}

function useControls(
  { close, step, previous, next }: Readonly<ReturnType<typeof useNavigation>>,
  { listed, remove }: Readonly<Pick<ReaderControls, "listed" | "remove">>,
): ReaderControls {
  const { announce } = useShell();
  const hasPrevious = previous !== null;
  const hasNext = next !== null;

  return useMemo<ReaderControls>(
    () => ({
      listed,
      remove,
      announce,
      steps: { previous: hasPrevious, next: hasNext },
      step,
      close,
    }),
    [announce, close, hasNext, hasPrevious, listed, remove, step],
  );
}

export function useReaderControls({
  list,
  query,
  route,
  attend,
  pane,
}: Readonly<{
  list: ListState;
  query: string;
  route: Route;
  attend: (attention: Attention) => void;
  pane: RefObject<HTMLElement | null>;
}>): ReaderState {
  const { openId } = route;
  const reading = useReading(list, route, query);
  const heirRef = useRef<Heir | null>(null);
  const navigation = useNavigation(list, reading, route);
  const remove = useDeletion({ list, reading, route, heirRef });
  const controls = useControls(navigation, {
    listed: listedIn(list, openId),
    remove,
  });

  const { wanted: focusTaken } = useShell().searchKey;

  useReturnFocus({ list, openId, reading, attend, pane, heirRef, focusTaken });

  return { open: navigation.open, controls };
}
