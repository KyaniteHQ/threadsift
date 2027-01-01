import { useCallback, useEffect, useEffectEvent, useMemo, useState } from "react";

import { LIBRARY_PATH, listAddress, pathOf } from "../base/address.ts";
import type { Route } from "../base/routing.ts";
import { topmostModal } from "../base/topmost-modal.ts";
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

function isTypedInto(target: EventTarget | null): boolean {
  return target instanceof HTMLElement && target.matches(":read-write");
}

export function useSearchKey({ now, navigate }: Pick<Route, "now" | "navigate">): SearchKey {
  const [wanted, setWanted] = useState(false);

  const press = useEffectEvent((event: KeyboardEvent) => {
    if (event.defaultPrevented || !isSearchKey(event) || topmostModal() !== null) return;
    if (event.target instanceof HTMLTextAreaElement) return;

    const list = listAddress(now());
    const inLibrary = pathOf(list) === LIBRARY_PATH;

    if (!inLibrary && isTypedInto(event.target)) return;

    event.preventDefault();
    navigate(inLibrary ? list : LIBRARY_PATH);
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
