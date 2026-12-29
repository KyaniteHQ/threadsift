import type { More } from "../base/list-paging.ts";
import { LOADING_MORE, LOAD_MORE, RETRY_LABEL } from "../base/text.ts";
import { AssertiveNote } from "./Alert.tsx";
import type { LoadMorePress } from "./use-load-more-focus.ts";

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
  loadMore: LoadMorePress;
}>) {
  return (
    <div className="load-more">
      <AssertiveNote>{more === "failed" ? failedText : null}</AssertiveNote>
      <button type="button" className="btn btn-quiet" aria-disabled={disabled} onClick={loadMore}>
        {moreLabel(more)}
      </button>
    </div>
  );
}
