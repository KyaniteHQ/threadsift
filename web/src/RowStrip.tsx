import { useCallback } from "react";

import type { ReadingState } from "../../src/core/contract/item-contract.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { OwnerOnly } from "./database-context.ts";
import { KeptStrip } from "./ItemRowLines.tsx";
import type { RowIds } from "./ItemRowParts.tsx";
import { markLabel } from "./use-marks.ts";
import type { Mark } from "./use-marks.ts";
import { useTooltip } from "./use-tooltip.ts";

function ReadDot({
  item,
  state,
  mark,
  id,
  titleId,
}: Readonly<{ item: Item; state: ReadingState; mark: Mark; id: string; titleId: string }>) {
  const label = markLabel(state);
  const tip = useTooltip(label);

  const press = useCallback(() => {
    mark(item, state !== "read");
  }, [item, mark, state]);

  return (
    <button
      type="button"
      id={id}
      className="it-dot"
      data-state={state}
      aria-label={label}
      aria-labelledby={`${id} ${titleId}`}
      {...tip}
      onClick={press}
    />
  );
}

export function RowStrip({
  item,
  state,
  mark,
  ids,
}: Readonly<{ item: Item; state: ReadingState; mark: Mark; ids: RowIds }>) {
  return (
    <div className="it-strip">
      <OwnerOnly>
        <ReadDot item={item} state={state} mark={mark} id={ids.dot} titleId={ids.title} />
      </OwnerOnly>
      <KeptStrip item={item} id={ids.meta} />
    </div>
  );
}
