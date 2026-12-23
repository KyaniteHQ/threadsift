import { useCallback } from "react";

import { itemIdOf } from "../../src/core/contract/item-path.ts";
import { pathOf } from "./address.ts";
import type { Attention } from "./ItemRow.tsx";
import { neighbours } from "./list-state.ts";
import type { ListState } from "./list-state.ts";
import type { Route } from "./routing.ts";

export interface LibraryDom {
  readonly inReader: () => boolean;
  readonly appOf: () => Element | null;
}

type Stepping = Readonly<{
  list: ListState;
  route: Route;
  attend: (attention: Attention) => void;
  dom: LibraryDom;
  focusTitleOf: (id: number | null) => void;
}>;

function useGoTo({
  route,
  attend,
  dom,
  focusTitleOf,
}: Pick<Stepping, "route" | "attend" | "dom" | "focusTitleOf">) {
  const { step } = route;
  const { inReader } = dom;

  return useCallback(
    (id: number): void => {
      const fromReader = inReader();
      focusTitleOf(fromReader ? id : null);
      attend({ id, focus: !fromReader });
      step(id);
    },
    [attend, focusTitleOf, inReader, step],
  );
}

export function useStep({ list, route, attend, dom, focusTitleOf }: Stepping) {
  const { now } = route;
  const goTo = useGoTo({ route, attend, dom, focusTitleOf });

  return useCallback(
    (direction: 1 | -1) => {
      const openId = itemIdOf(pathOf(now().address));

      if (openId === null) return;

      const { previous, next } = neighbours(list, openId);
      const id = direction > 0 ? next : previous;

      if (id !== null) goTo(id);
    },
    [goTo, list, now],
  );
}
