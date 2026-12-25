import { useEffect, useLayoutEffect } from "react";
import type { RefObject } from "react";

import { NOTHING } from "../../../src/core/contract/nothing.ts";
import { NO_HEADINGS, postHeadingsIn } from "./post-headings.ts";
import type { PostHeading } from "./post-headings.ts";
import { watchFades } from "./scroll-fades.ts";

const CHANGES = { childList: true, subtree: true, characterData: true } as const;

function sameHeadings(
  first: ReadonlyArray<PostHeading>,
  second: ReadonlyArray<PostHeading>,
): boolean {
  return (
    first.length === second.length &&
    first.every(
      ({ index, level, title }, at) =>
        index === second[at]?.index && level === second[at].level && title === second[at].title,
    )
  );
}

function watchHeadings(
  post: HTMLElement,
  report: (headings: ReadonlyArray<PostHeading>) => void,
): () => void {
  let shown = NO_HEADINGS;

  const read = (): void => {
    const next = postHeadingsIn(post);

    if (!sameHeadings(shown, next)) {
      shown = next;
      report(next);
    }
  };

  read();

  const observer = new MutationObserver(read);

  observer.observe(post, CHANGES);

  return () => {
    observer.disconnect();
    report(NO_HEADINGS);
  };
}

export function usePostTextRoot(
  root: RefObject<HTMLElement | null>,
  onHeadings: ((headings: ReadonlyArray<PostHeading>) => void) | null,
): void {
  useEffect(() => (root.current === null ? undefined : watchFades(root.current)), [root]);

  useLayoutEffect(() => {
    const post = root.current;

    return onHeadings === null || post === null ? NOTHING : watchHeadings(post, onHeadings);
  }, [onHeadings, root]);
}
