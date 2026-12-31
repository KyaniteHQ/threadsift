import type { More } from "../base/list-paging.ts";
import { LOADING_MORE, LOAD_MORE, RETRY_LABEL } from "../base/text.ts";
import { AssertiveNote } from "./Alert.tsx";
import { PLAIN_BUTTON_CLASS } from "./button-class.ts";
import type { LoadMorePress } from "./use-load-more-focus.ts";

function moreLabel(more: More): string {
  if (more === "loading") return LOADING_MORE;

  return more === "failed" ? RETRY_LABEL : LOAD_MORE;
}

export function LoadMore({
  more,
  failedText,
  loadMore,
}: Readonly<{
  more: More;
  failedText: string;
  loadMore: LoadMorePress;
}>) {
  return (
    <div>
      <AssertiveNote className="text-body empty:hidden">
        {more === "failed" ? failedText : null}
      </AssertiveNote>
      <button
        type="button"
        className={PLAIN_BUTTON_CLASS}
        aria-disabled={more === "loading"}
        onClick={loadMore}
      >
        {moreLabel(more)}
      </button>
    </div>
  );
}
