import { useMemo } from "react";

import { useHidden } from "./use-hidden.ts";
import type { DetailState } from "./use-item-detail.ts";

export function useShownDetail(state: DetailState): DetailState {
  const hidden = useHidden();

  return useMemo(() => {
    if (state.status !== "ready") return state;

    const related = state.detail.related.filter(({ id }) => !hidden.has(id));

    return related.length === state.detail.related.length
      ? state
      : { ...state, detail: { ...state.detail, related } };
  }, [hidden, state]);
}
