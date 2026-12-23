import { useId, useRef } from "react";

import type { Item } from "../../src/core/contract/item-wire.ts";
import type { ReaderComponent } from "./lazy-pages.tsx";
import { ArrivalContext, useNewArrival } from "./place-arrival.ts";
import { ReaderUnread } from "./ReaderUnread.tsx";
import { SharedItem } from "./SharedItem.tsx";
import type { RetryOpened } from "./use-list-actions.ts";
import { useHeldPanelState } from "./use-panel.ts";
import type { ReaderControls } from "./use-reader-controls.ts";
import type { Look } from "./use-root.ts";

export function ReaderPane({
  reader: Reader,
  item,
  controls,
  look,
  tryAgain,
  failed,
  lookAgain,
}: Readonly<{
  reader: ReaderComponent | null;
  item: Item | null;
  controls: ReaderControls;
  look: Look;
  tryAgain: RetryOpened;
  failed: boolean;
  lookAgain: () => void;
}>) {
  const slot = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const arrival = useNewArrival();
  const panel = useHeldPanelState(item === null ? null : String(item.id));

  if (item === null || Reader === null) {
    return (
      <div className="reader-slot">
        <ReaderUnread failed={failed} retry={lookAgain} close={controls.close} />
      </div>
    );
  }

  return (
    <ArrivalContext value={arrival}>
      <SharedItem key={item.id} id={item.id} grid={look.settings.layout === "grid"}>
        <div ref={slot} className="reader-slot">
          <Reader
            item={item}
            slot={slot}
            controls={controls}
            look={look}
            titleId={titleId}
            panel={panel}
            tryAgain={tryAgain}
          />
        </div>
      </SharedItem>
    </ArrivalContext>
  );
}
