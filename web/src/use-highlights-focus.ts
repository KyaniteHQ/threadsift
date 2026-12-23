import type { RefObject } from "react";

import { CHILD_ROWS, useFocusNewRows } from "./use-focus-new-rows.ts";
import type { LoadedRows } from "./use-focus-new-rows.ts";

export function useFocusNewEntries(
  list: RefObject<HTMLOListElement | null>,
  rows: Readonly<LoadedRows>,
): (from: number | null) => void {
  return useFocusNewRows(list, rows, { link: ".hp-open", row: CHILD_ROWS });
}
