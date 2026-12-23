import { useMemo, useRef } from "react";
import type { RefObject } from "react";

import type { Item } from "../../src/core/contract/item-wire.ts";
import type { Attention } from "./ItemRow.tsx";
import type { Writes } from "./library.ts";
import type { ListState } from "./list-state.ts";
import type { Steps } from "./reading-order.ts";
import type { Route } from "./routing.ts";
import { useShell } from "./shell-context.ts";
import { useDeletion } from "./use-deletion.ts";
import { useNavigation } from "./use-navigation.ts";
import { useReading } from "./use-open-item.ts";
import { useReturnFocus } from "./use-return-focus.ts";
import type { Heir } from "./use-return-focus.ts";

export interface ReaderControls {
  readonly reloadList: Writes["reloadList"];
  readonly reloadSearch: Writes["reloadSearch"];
  readonly confirm: Writes["confirm"];
  readonly listed: boolean | null;
  readonly progress: Writes["progress"];
  readonly remove: (item: Item) => Promise<void>;
  readonly forget: (id: number) => void;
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
  readonly readerCard: number | null;
  readonly controls: ReaderControls;
}

function useControls(
  { reloadList, reloadSearch, confirm, forget, progress }: Writes,
  { close, step, previous, next }: Readonly<ReturnType<typeof useNavigation>>,
  { listed, remove }: Readonly<Pick<ReaderControls, "listed" | "remove">>,
): ReaderControls {
  const { announce } = useShell();
  const hasPrevious = previous !== null;
  const hasNext = next !== null;

  return useMemo<ReaderControls>(
    () => ({
      reloadList,
      reloadSearch,
      confirm,
      listed,
      progress,
      remove,
      forget,
      announce,
      steps: { previous: hasPrevious, next: hasNext },
      step,
      close,
    }),
    [
      announce,
      close,
      confirm,
      forget,
      hasNext,
      hasPrevious,
      listed,
      progress,
      reloadList,
      reloadSearch,
      remove,
      step,
    ],
  );
}

export function useReaderControls({
  list,
  route,
  attend,
  writes,
  pane,
}: Readonly<{
  list: ListState;
  route: Route;
  attend: (attention: Attention) => void;
  writes: Writes;
  pane: RefObject<HTMLElement | null>;
}>): ReaderState {
  const { announce } = useShell();
  const { openId } = route;
  const reading = useReading(list, route);
  const heirRef = useRef<Heir | null>(null);
  const navigation = useNavigation(list, reading, route);
  const remove = useDeletion({ list, reading, route, heirRef, announce, remove: writes.remove });
  const controls = useControls(writes, navigation, {
    listed: listedIn(list, openId),
    remove,
  });

  useReturnFocus({ list, openId, reading, attend, pane, heirRef });

  return { open: navigation.open, readerCard: navigation.readerCard, controls };
}
