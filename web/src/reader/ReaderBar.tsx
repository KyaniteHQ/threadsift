import type { Item } from "../../../src/core/contract/item-wire.ts";
import type { ReaderControls } from "../frame/use-reader-controls.ts";
import type { PanelState } from "../kit/use-panel.ts";
import type { Look } from "../look/look.ts";
import { BackControl } from "./BackControl.tsx";
import { ReaderActions } from "./ReaderActions.tsx";

export function ReaderBar({
  item,
  controls,
  look,
  panel,
  listsComments,
  toMine,
}: Readonly<{
  item: Item;
  controls: ReaderControls;
  look: Look;
  panel: PanelState;
  listsComments: boolean;
  toMine: boolean;
}>) {
  return (
    <div className="rd-bar">
      <BackControl close={controls.close} />
      <ReaderActions {...{ item, controls, look, panel, listsComments, toMine }} />
    </div>
  );
}
