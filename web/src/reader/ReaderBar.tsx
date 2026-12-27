import { useEffect, useRef } from "react";
import type { ComponentProps, RefObject } from "react";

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
}: ComponentProps<typeof ReaderActions>) {
  const bar = useRef<HTMLDivElement>(null);

  useProgress(bar);

  return (
    <div ref={bar} className="rd-bar">
      <BackControl close={controls.close} />
      <ReaderActions {...{ item, controls, look, panel, listsComments }} />
      <i className="rd-progress" aria-hidden="true" />
    </div>
  );
}
