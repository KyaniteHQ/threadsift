import type { MouseEvent } from "react";

import { AssertiveNote } from "./Alert.tsx";
import type { More } from "./list-paging.ts";
import { LOADING_MORE, LOAD_MORE, RETRY_LABEL } from "./text.ts";

function moreLabel(more: More): string {
  if (more === "loading") return LOADING_MORE;

  return more === "failed" ? RETRY_LABEL : LOAD_MORE;
}

export function LoadMore({
  more,
  failedText,
  disabled,
  loadMore,
}: Readonly<{
  more: More;
  failedText: string;
  disabled: boolean;
  loadMore: (event: MouseEvent<HTMLButtonElement>) => void;
}>) {
  return (
    <div className="rl-more">
      <AssertiveNote>{more === "failed" ? failedText : null}</AssertiveNote>
      <button type="button" className="btn btn-quiet" aria-disabled={disabled} onClick={loadMore}>
        {moreLabel(more)}
      </button>
    </div>
  );
}
