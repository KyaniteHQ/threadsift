import { useCallback, useMemo, useState } from "react";

import { itemPath } from "../../src/core/contract/item-path.ts";
import type { Attention } from "./ItemRow.tsx";
import { neighbours } from "./list-state.ts";
import type { ListState } from "./list-state.ts";
import type { Route } from "./routing.ts";
import { useCardReturn } from "./use-card-return.ts";
import { useStep } from "./use-step.ts";
import type { LibraryDom } from "./use-step.ts";

function useReaderCard(openId: number | null) {
  const [card, setCard] = useState(openId);

  if (openId !== null && openId !== card) setCard(openId);

  return [openId === null ? card : null, setCard] as const;
}

export function useNavigation({
  list,
  route,
  attend,
  dom,
  covers,
}: Readonly<{
  list: ListState;
  route: Route;
  attend: (attention: Attention) => void;
  dom: LibraryDom;
  covers: boolean;
}>) {
  const { openId, navigate, leave } = route;
  const { appOf } = dom;
  const [titleFocus, focusTitleOf] = useState<number | null>(null);
  const [readerCard, pickCard] = useReaderCard(openId);

  const open = useCallback(
    (id: number) => {
      focusTitleOf(null);
      attend({ id, focus: !covers });
      pickCard(id);
      navigate(itemPath(id));
    },
    [attend, covers, navigate, pickCard],
  );

  useCardReturn({ list, openId, covers, attend, appOf });

  const step = useStep({ list, route, attend, dom, focusTitleOf });

  const adjacent = neighbours(list, openId);
  const previous = adjacent.previous !== null;
  const next = adjacent.next !== null;
  const steps = useMemo(() => ({ previous, next }), [previous, next]);

  return {
    open,
    close: leave,
    step,
    titleFocus,
    steps,
    readerCard: covers ? readerCard : null,
  };
}
