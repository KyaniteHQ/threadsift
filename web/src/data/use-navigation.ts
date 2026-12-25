import { useCallback } from "react";

import { itemIdOf, itemPath } from "../../../src/core/contract/item-path.ts";
import { pathOf } from "../base/address.ts";
import type { Route } from "../base/routing.ts";
import type { ListState } from "./list-state.ts";
import { stepsOf } from "./reading-order.ts";
import type { Reading, Steps } from "./reading-order.ts";

const NO_STEPS: Steps = { previous: null, next: null };

export function useNavigation(list: ListState, reading: Reading, route: Route) {
  const { openId, navigate, leave, now, step: stepTo } = route;

  const open = useCallback(
    (id: number) => {
      navigate(itemPath(id));
    },
    [navigate],
  );

  const step = useCallback(
    (direction: keyof Steps) => {
      const from = itemIdOf(pathOf(now().address));
      const id = from === null ? null : stepsOf(reading, list, from)[direction];

      if (id !== null) stepTo(id);
    },
    [list, now, reading, stepTo],
  );

  const { previous, next } = openId === null ? NO_STEPS : stepsOf(reading, list, openId);

  return { open, close: leave, step, previous, next };
}
