import { useEffect, useId, useMemo, useRef } from "react";

import type { Item } from "../../src/core/contract/item-wire.ts";
import { HighlightsProvider } from "./Highlights.tsx";
import type { SectionIds } from "./reader-sections.ts";
import { READER_FAILED, READER_STALE } from "./reader-text.ts";
import { Agent } from "./ReaderColumn.tsx";
import { Original } from "./ReaderOriginal.tsx";
import { ReaderSideContent } from "./ReaderSideContent.tsx";
import { AlertRegion, StatusRegion } from "./RetryRegions.tsx";
import type { SideSlot } from "./side-column.ts";
import type { Copy, DetailActions, DetailState } from "./use-item-detail.ts";
import type { RetryOpened } from "./use-list-actions.ts";
import { quoteLines } from "./x-quote-lines.ts";
import { XAttributionScope } from "./XPostByline.tsx";

function useSectionIds(): SectionIds {
  const base = useId();

  return useMemo(
    () => ({
      summary: `${base}summary`,
      post: `${base}post`,
      related: `${base}related`,
      comments: `${base}comments`,
    }),
    [base],
  );
}

function copyOf(state: DetailState): Copy | null {
  return state.status === "ready" ? state.copy : null;
}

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
  const copy = copyOf(state);

  useFailedRereadNotice(copy, announce);

  return (
    <>
      <AlertRegion
        className="rd-orig"
        buttonClass="btn btn-block"
        text={state.status === "failed" ? READER_FAILED : null}
        retry={retry}
      />
      <StatusRegion
        className="rd-orig"
        buttonClass="btn btn-block"
        text={copy === "earlier" || copy === "rereading" ? READER_STALE : null}
        busy={copy === "rereading"}
        retry={retry}
      />
    </>
  );
}

type Detail = Extract<DetailState, { status: "ready" }>["detail"];

function useXAttribution(
  { id, source }: Readonly<Item>,
  { xAttribution, postText, quoteChain }: Readonly<Detail>,
) {
  return useMemo(
    () =>
      source === "x"
        ? { itemId: id, profiles: xAttribution, quotes: quoteLines(postText, quoteChain) }
        : null,
    [id, source, xAttribution, postText, quoteChain],
  );
}

export function ReaderContent({
  item,
  state,
  actions,
  side,
  announce,
  tryAgain,
  now,
}: Readonly<{
  item: Item;
  state: Extract<DetailState, { status: "ready" }>;
  actions: DetailActions;
  side: SideSlot;
  announce: (text: string) => void;
  tryAgain: RetryOpened;
  now: number;
}>) {
  const { detail } = state;
  const attribution = useXAttribution(item, detail);
  const ids = useSectionIds();

  return (
    <HighlightsProvider
      itemId={item.id}
      view={detail.highlights}
      note={detail.note.body}
      actions={actions}
      announce={announce}
    >
      <Agent item={item} detail={detail} summaryId={ids.summary} tryAgain={tryAgain} />
      <XAttributionScope value={attribution}>
        <Original
          announce={announce}
          tryAgain={tryAgain}
          item={item}
          detail={detail}
          now={now}
          ids={ids}
          onHeadings={side.report}
        />
      </XAttributionScope>
      <ReaderSideContent {...{ item, detail, side, ids }} noteSaved={actions.noteSaved} />
    </HighlightsProvider>
  );
}
