import { useEffect, useRef } from "react";

import { itemPath } from "../../src/core/contract/item-path.ts";
import { LIBRARY_PATH } from "./address.ts";
import type { Attention } from "./ItemRow.tsx";
import type { ListState } from "./list-state.ts";
import type { Route } from "./routing.ts";

export function useAutoOpen({
  list,
  route: { address, openId, visit, now, replace },
  wide,
  attend,
}: Readonly<{
  list: ListState;
  route: Route;
  wide: boolean;
  attend: (attention: Attention) => void;
}>): void {
  const settled = useRef(false);
  const elsewhere = wide && openId === null && address !== LIBRARY_PATH;

  useEffect(() => {
    if (settled.current || elsewhere || list.status !== "ready" || now().visit !== visit) return;

    settled.current = true;

    const first = list.items[0];

    if (!wide || openId !== null || first === undefined) return;

    attend({ id: first.id, focus: false });
    replace(itemPath(first.id), visit);
  }, [attend, list, now, openId, replace, elsewhere, visit, wide]);
}
