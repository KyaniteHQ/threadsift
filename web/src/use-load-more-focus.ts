import { useCallback, useRef } from "react";
import type { MouseEvent } from "react";

import { CHILD_ROWS, useFocusNewRows } from "./use-focus-new-rows.ts";
import type { LoadedRows } from "./use-focus-new-rows.ts";

const ROW_LINK = ".rl-open";

export function useLoadMoreFocus(loadMore: () => boolean, rows: Readonly<LoadedRows>) {
  const list = useRef<HTMLOListElement>(null);
  const expectFocus = useFocusNewRows(list, rows, { link: ROW_LINK, row: CHILD_ROWS });
  const { count } = rows;

  const more = useCallback(
    (event: MouseEvent<HTMLButtonElement>) => {
      if (loadMore()) expectFocus(event.detail === 0 ? count : null);
    },
    [count, expectFocus, loadMore],
  );

  return { list, more };
}
