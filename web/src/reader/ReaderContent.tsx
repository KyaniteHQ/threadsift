import { useId, useMemo } from "react";

import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import type { RetryOpened } from "../frame/use-list-actions.ts";
import type { DetailState } from "./detail-state.ts";
import { useExactCopy } from "./exact-copy.ts";
import { HighlightsProvider } from "./Highlights.tsx";
import type { SectionIds } from "./reader-sections.ts";
import { Agent } from "./ReaderColumn.tsx";
import { Contents } from "./ReaderContents.tsx";
import { ReaderMine } from "./ReaderMine.tsx";
import { Original } from "./ReaderOriginal.tsx";
import { Related } from "./Related.tsx";
import type { ContentsList } from "./use-contents.ts";
import { useExactQuotes } from "./use-exact-quotes.ts";
import type { DetailActions } from "./use-item-detail.ts";
import { useWholeParagraph } from "./whole-paragraph.ts";
import { quoteLines } from "./x-quote-lines.ts";
import { XAttributionScope } from "./XPostByline.tsx";

function useSectionIds(): SectionIds {
  const base = useId();

  return useMemo(
    () => ({
      keyPoints: `${base}key-points`,
      fromComments: `${base}from-comments`,
      post: `${base}post`,
      related: `${base}related`,
      comments: `${base}comments`,
    }),
    [base],
  );
}

function useXAttribution(
  { id, source }: Readonly<Item>,
  { xAttribution, postText, quoteChain }: Readonly<ItemDetail>,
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
  contents,
  announce,
  tryAgain,
  now,
}: Readonly<{
  item: Item;
  state: Extract<DetailState, { status: "ready" }>;
  actions: DetailActions;
  contents: ContentsList;
  announce: (text: string) => void;
  tryAgain: RetryOpened;
  now: number;
}>) {
  const { detail } = state;
  const attribution = useXAttribution(item, detail);
  const exactQuote = useExactQuotes(item.source, detail);
  const ids = useSectionIds();

  useExactCopy();
  useWholeParagraph();

  return (
    <HighlightsProvider
      item={item}
      view={detail.highlights}
      exactQuote={exactQuote}
      note={detail.note.body}
      actions={actions}
      announce={announce}
    >
      {contents.shown ? (
        <Contents entries={contents.entries} language={item.postLanguage} ids={ids} />
      ) : null}
      <div className="rd-main">
        <Agent item={item} detail={detail} ids={ids} tryAgain={tryAgain} />
        <XAttributionScope value={attribution}>
          <Original
            announce={announce}
            reload={actions.reload}
            tryAgain={tryAgain}
            item={item}
            detail={detail}
            now={now}
            ids={ids}
            onHeadings={contents.report}
          />
        </XAttributionScope>
      </div>
      <ReaderMine item={item} detail={detail} noteSaved={actions.noteSaved} />
      <Related entries={detail.related} id={ids.related} />
    </HighlightsProvider>
  );
}
