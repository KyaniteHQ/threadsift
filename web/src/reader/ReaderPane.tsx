import { useRef } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { TroubleLine } from "../frame/TroubleLine.tsx";
import type { RetryOpened } from "../frame/use-list-actions.ts";
import type { ReaderControls } from "../frame/use-reader-controls.ts";
import { DemoNotice } from "../kit/DemoNotice.tsx";
import type { Look } from "../look/look.ts";
import { ArrivalContext, useNewArrival } from "./place-arrival.ts";
import { READER_BODY_CLASS, READER_CLASS, READER_NOTICE_CLASS } from "./reader-class.ts";
import { READER_FAILED } from "./reader-text.ts";
import type { ReaderComponent } from "./Reader.tsx";
import { ReaderBar } from "./ReaderBar.tsx";
import { ReaderGhost } from "./ReaderGhost.tsx";

function ReaderUnread({
  failed,
  retry,
  close,
}: Readonly<{ failed: boolean; retry: () => void; close: () => void }>) {
  return (
    <div data-topic="none">
      <DemoNotice />
      <ReaderBar close={close} />
      <main className={READER_BODY_CLASS} aria-busy={!failed}>
        {failed ? (
          <div className={READER_NOTICE_CLASS}>
            <TroubleLine text={READER_FAILED} retry={retry} />
          </div>
        ) : (
          <ReaderGhost />
        )}
      </main>
    </div>
  );
}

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
  const arrival = useNewArrival();

  if (item === null || Reader === null) {
    return (
      <div className={READER_CLASS} data-reader>
        <ReaderUnread failed={failed} retry={lookAgain} close={controls.close} />
      </div>
    );
  }

  return (
    <ArrivalContext value={arrival}>
      <div key={item.id} ref={slot} className={READER_CLASS} data-reader>
        <Reader item={item} slot={slot} controls={controls} look={look} tryAgain={tryAgain} />
      </div>
    </ArrivalContext>
  );
}
