import type { MouseEvent } from "react";

import { AssertiveNote } from "./Alert.tsx";
import type { More } from "./list-paging.ts";
import { LOADING_MORE, LOAD_MORE, RETRY_LABEL } from "./text.ts";

const VARIANTS = {
  page: { box: "rl-more", button: "btn btn-quiet", loading: LOADING_MORE },
  column: { box: "noresults", button: "btn", loading: LOAD_MORE },
} as const;

type Variant = keyof typeof VARIANTS;

function moreLabel(more: More, loading: string): string {
  if (more === "loading") return loading;

  return more === "failed" ? RETRY_LABEL : LOAD_MORE;
}

export function LoadMore({
  more,
  failedText,
  disabled,
  loadMore,
  variant = "page",
}: Readonly<{
  more: More;
  failedText: string;
  disabled: boolean;
  loadMore: (event: MouseEvent<HTMLButtonElement>) => void;
  variant?: Variant;
}>) {
  const { box, button, loading } = VARIANTS[variant];

  return (
    <div className={box}>
      <AssertiveNote>{more === "failed" ? failedText : null}</AssertiveNote>
      <button type="button" className={button} aria-disabled={disabled} onClick={loadMore}>
        {moreLabel(more, loading)}
      </button>
    </div>
  );
}
