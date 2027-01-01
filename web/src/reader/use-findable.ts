import { useLayoutEffect, useRef } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";

export function useFindable<Folded extends HTMLElement = HTMLOListElement>(
  folded: boolean,
  unfold: (() => void) | undefined,
) {
  const list = useRef<Folded>(null);

  useLayoutEffect(() => {
    const element = list.current;

    if (element === null || !folded || unfold === undefined) return NOTHING;

    element.setAttribute("hidden", "until-found");
    element.addEventListener("beforematch", unfold);

    return () => {
      element.removeAttribute("hidden");
      element.removeEventListener("beforematch", unfold);
    };
  }, [folded, unfold]);

  return list;
}
