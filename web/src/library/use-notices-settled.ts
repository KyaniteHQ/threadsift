import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { useVisitor } from "../data/database-context.ts";
import { TIDYINGS, WAITING } from "../store/queries.ts";

const HOLD_MS = 1000;

export function useNoticesSettled(): boolean {
  const enabled = !useVisitor();
  const tidyings = useQuery({ ...TIDYINGS, enabled });
  const waiting = useInfiniteQuery({ ...WAITING, enabled });
  const [late, setLate] = useState(false);
  const pending = enabled && !late && (tidyings.isPending || waiting.isPending);

  useEffect(() => {
    const timer = pending ? window.setTimeout(setLate, HOLD_MS, true) : 0;

    return () => {
      window.clearTimeout(timer);
    };
  }, [pending]);

  return !pending;
}
