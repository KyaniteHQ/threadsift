import { useCallback } from "react";

import type { ReadingState } from "../../src/core/contract/item-contract.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import type { RowIds } from "./ItemRowParts.tsx";
import { Tooltip } from "./Tooltip.tsx";
import { markLabel } from "./use-marks.ts";
import type { Mark } from "./use-marks.ts";

export function ReadDot({
  item,
  state,
  mark,
  ids,
}: Readonly<{ item: Item; state: ReadingState; mark: Mark; ids: RowIds }>) {
  const label = markLabel(state);

  const press = useCallback(() => {
    mark(item, state !== "read");
  }, [item, mark, state]);

  return (
    <Tooltip text={label}>
      <button
        type="button"
        id={ids.dot}
        className="it-dot"
        data-state={state}
        aria-label={label}
        aria-labelledby={`${ids.dot} ${ids.title}`}
        onClick={press}
      />
    </Tooltip>
  );
}
