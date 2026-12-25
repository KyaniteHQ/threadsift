import { useEffect, useRef } from "react";
import type { RefObject } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { LIBRARY_PATH } from "../base/address.ts";
import { useRoute } from "../base/navigate-context.ts";
import { pageNameAt } from "../base/pages.ts";
import type { ReaderControls } from "../frame/use-reader-controls.ts";
import type { PanelState } from "../kit/use-panel.ts";
import type { Look } from "../look/look.ts";
import { BackControl } from "./BackControl.tsx";
import { ReaderActions } from "./ReaderActions.tsx";
import { followProgress } from "./reading-progress.ts";

function useProgress(bar: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const element = bar.current;
    const slot = element?.closest<HTMLElement>(".reader-slot") ?? null;

    return element === null || slot === null ? undefined : followProgress(slot, element);
  }, [bar]);
}

export function ReaderBar({
  item,
  controls,
  look,
  panel,
  listsComments,
}: Readonly<{
  item: Item;
  controls: ReaderControls;
  look: Look;
  panel: PanelState;
  listsComments: boolean;
}>) {
  const bar = useRef<HTMLDivElement>(null);
  const { back } = useRoute();

  useProgress(bar);

  return (
    <div ref={bar} className="rd-bar">
      <BackControl page={pageNameAt(back ?? LIBRARY_PATH)} close={controls.close} />
      <ReaderActions {...{ item, controls, look, panel, listsComments }} />
      <i className="rd-progress" aria-hidden="true" />
    </div>
  );
}
