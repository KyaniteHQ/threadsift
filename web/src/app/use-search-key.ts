import { useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";

import { isItem, listAddress } from "../base/address.ts";
import type { Route } from "../base/routing.ts";
import type { SearchKey } from "../frame/shell-context.ts";

function isSearchKey({
  key,
  ctrlKey,
  metaKey,
  shiftKey,
  altKey,
}: Readonly<Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "shiftKey" | "altKey">>): boolean {
  return key.toLowerCase() === "k" && ctrlKey !== metaKey && !shiftKey && !altKey;
}

export function useSearchKey({ now, navigate }: Pick<Route, "now" | "navigate">): SearchKey {
  const [wanted, setWanted] = useState(false);

  const press = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || !isSearchKey(event)) return;
    if (event.target instanceof HTMLTextAreaElement && !("box" in event.target.dataset)) return;

    event.preventDefault();

    const entry = now();

    if (isItem(entry.address)) navigate(listAddress(entry));
    setWanted(true);
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      press(event);
    };

    document.addEventListener("keydown", onKeyDown);

    return () => {
      document.removeEventListener("keydown", onKeyDown);
    };
  }, []);

  const reached = useCallback(() => {
    setWanted(false);
  }, []);

  return useMemo(() => ({ wanted, reached }), [reached, wanted]);
}
