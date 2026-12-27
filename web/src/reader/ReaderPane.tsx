import { useId, useRef } from "react";
import type { ComponentProps } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { SharedItem } from "../frame/SharedItem.tsx";
import { useHeldPanelState } from "../kit/use-panel.ts";
import { ArrivalContext, useNewArrival } from "./place-arrival.ts";
import type { ReaderComponent } from "./Reader.tsx";
import { ReaderUnread } from "./ReaderUnread.tsx";

export function ReaderPane({
  reader: Reader,
  item,
  controls,
  look,
  tryAgain,
  failed,
  lookAgain,
}: Pick<ComponentProps<ReaderComponent>, "controls" | "look" | "tryAgain"> &
  Readonly<{
    reader: ReaderComponent | null;
    item: Item | null;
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
      <SharedItem key={item.id} id={item.id}>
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
