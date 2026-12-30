import { useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useEffectEvent } from "react";

import { knownRow } from "./list-state.ts";
import type { ListState } from "./list-state.ts";
import { lookupQuery } from "./queries.ts";

export function useLookup(
  list: ListState,
  id: number | null,
  visit: number,
  gone: (visit: number) => void,
) {
  const missing = id === null || knownRow(list, id) !== undefined ? null : id;
  const { data, isError, refetch } = useQuery(lookupQuery(missing));
  const leave = useEffectEvent(gone);

  useEffect(() => {
    if (data === "gone") leave(visit);
  }, [data, visit]);

  const lookAgain = useCallback(() => {
    void refetch();
  }, [refetch]);

  return { lookupFailed: isError, lookAgain };
}
