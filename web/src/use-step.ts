import { useCallback } from "react";

import { itemIdOf } from "../../src/core/contract/item-path.ts";
import type { Attention } from "./ItemRow.tsx";
import { neighbours } from "./list-state.ts";
import type { ListState } from "./list-state.ts";
import { focusNeighbourCard } from "./reveal.ts";
import { currentPath } from "./routing.ts";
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
  covers: boolean;
}>;

function useGoTo({
  route,
  attend,
  dom,
  focusTitleOf,
}: Pick<Stepping, "route" | "attend" | "dom" | "focusTitleOf">) {
  const { openItem } = route;
  const { inReader } = dom;

  return useCallback(
    (id: number): void => {
      const fromReader = inReader();
      focusTitleOf(fromReader ? id : null);
      attend({ id, focus: !fromReader });
      openItem(id, "step");
    },
    [attend, focusTitleOf, inReader, openItem],
  );
}

export function useStep({ list, route, attend, dom, focusTitleOf, covers }: Stepping) {
  const { appOf } = dom;
  const goTo = useGoTo({ route, attend, dom, focusTitleOf });

  return useCallback(
    (direction: 1 | -1) => {
      const shownId = itemIdOf(currentPath());

      if (shownId === null && covers) {
        focusNeighbourCard(appOf(), direction);

        return;
      }

      const { previous, next } = neighbours(list, shownId);
      const id = direction > 0 ? next : previous;

      if (id !== null) goTo(id);
    },
    [appOf, covers, goTo, list],
  );
}
