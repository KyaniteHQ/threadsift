import { useCallback } from "react";

import type { ReadingState } from "../../../src/core/contract/item-contract.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { Tooltip } from "../kit/Tooltip.tsx";
import { markLabel } from "../store/use-marks.ts";
import type { Mark } from "../store/use-marks.ts";
import type { RowIds } from "./ItemRowParts.tsx";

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
