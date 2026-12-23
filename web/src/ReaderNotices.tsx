import { useEffect, useRef } from "react";

import { READER_FAILED, READER_STALE } from "./reader-text.ts";
import { ReaderLoading } from "./ReaderColumn.tsx";
import { AlertRegion, StatusRegion } from "./RetryRegions.tsx";
import type { Copy, DetailState } from "./use-item-detail.ts";

function useFailedRereadNotice(copy: Copy | null, announce: (text: string) => void): void {
  const was = useRef(copy);

  useEffect(() => {
    if (was.current === "rereading" && copy === "earlier") announce(READER_STALE);

    was.current = copy;
  }, [announce, copy]);
}

export function ReaderNotices({
  state,
  retry,
  announce,
}: Readonly<{ state: DetailState; retry: () => void; announce: (text: string) => void }>) {
  const copy = state.status === "ready" ? state.copy : null;

  useFailedRereadNotice(copy, announce);

  return (
    <div className="rd-state">
      <AlertRegion
        className="rd-notice"
        buttonClass="btn"
        text={state.status === "failed" ? READER_FAILED : null}
        retry={retry}
      />
      <StatusRegion
        className="rd-notice"
        buttonClass="btn"
        text={copy === "earlier" || copy === "rereading" ? READER_STALE : null}
        busy={copy === "rereading"}
        retry={retry}
      />
      {state.status === "loading" ? <ReaderLoading /> : null}
    </div>
  );
}
