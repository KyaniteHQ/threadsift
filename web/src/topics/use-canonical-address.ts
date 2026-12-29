import { useEffect } from "react";

import { topicPath } from "../../../src/core/contract/topic-path.ts";
import type { Route } from "../base/routing.ts";

export function useCanonicalAddress(
  answeredKey: string | null,
  topicKey: string,
  { replace, visit }: Pick<Route, "replace" | "visit">,
) {
  useEffect(() => {
    if (answeredKey !== null && answeredKey !== topicKey) replace(topicPath(answeredKey), visit);
  }, [answeredKey, replace, topicKey, visit]);
}
