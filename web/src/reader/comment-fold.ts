import { useLayoutEffect, useState } from "react";
import type { RefObject } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { pixelsOf } from "../base/css-length.ts";

const FOLD_OVER_LINES = 8;

export function useCommentFold(box: RefObject<HTMLElement | null>): boolean {
  const [folds, setFolds] = useState(false);

  useLayoutEffect(() => {
    const element = box.current;
    const text = element?.firstElementChild ?? null;

    if (element === null || text === null) return NOTHING;

    const observer = new ResizeObserver(() => {
      const line = pixelsOf(getComputedStyle(element).lineHeight);

      setFolds(line !== null && element.scrollHeight / line > FOLD_OVER_LINES);
    });

    observer.observe(text);

    return () => {
      observer.disconnect();
    };
  }, [box]);

  return folds;
}
