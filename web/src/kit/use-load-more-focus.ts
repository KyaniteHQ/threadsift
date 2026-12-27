import { useMemo, useRef } from "react";
import type { MouseEvent } from "react";

import { useFocusNewRows } from "./use-focus-new-rows.ts";
import type { LoadedRows } from "./use-focus-new-rows.ts";

interface ListedRows extends LoadedRows {
  readonly row?: string;
  readonly link?: string;
}

const MOVES_FOCUS = Symbol("moves the focus to the first new row");

export type LoadMorePress = ReturnType<typeof useLoadMoreFocus>["more"];

export function useLoadMoreFocus<List extends HTMLElement = HTMLOListElement>(
  loadMore: () => boolean,
  { count, more: state, row = ":scope > *", link = ".rl-open" }: Readonly<ListedRows>,
) {
  const list = useRef<List>(null);
  const expectFocus = useFocusNewRows(list, { count, more: state }, { link, row });

  const more = useMemo(
    () =>
      Object.assign(
        (event: MouseEvent<HTMLButtonElement>) => {
          if (loadMore()) expectFocus(event.detail === 0 ? count : null);
        },
        { [MOVES_FOCUS]: true } as const,
      ),
    [count, expectFocus, loadMore],
  );

  return { list, more };
}
