import { useMemo } from "react";

import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { useVisitor } from "../data/database-context.ts";
import type { RetryOpened } from "../frame/use-list-actions.ts";
import { Comments } from "./Comments.tsx";
import type { DetailState } from "./detail-state.ts";
import { HighlightsProvider } from "./Highlights.tsx";
import { READER_GRID_CLASS } from "./reader-class.ts";
import { MINE_LABEL } from "./reader-text.ts";
import { ReaderDigest } from "./ReaderDigest.tsx";
import { ReaderMine } from "./ReaderMine.tsx";
import { Original } from "./ReaderOriginal.tsx";
import { Related } from "./Related.tsx";
import { RepositoryBlock } from "./RepositoryBlock.tsx";
import type { DetailActions } from "./use-item-detail.ts";
import { quoteLines } from "./x-quote-lines.ts";
import { XAttributionScope } from "./XPostByline.tsx";

const COLUMN_CLASS = "min-w-0 max-w-(--measure)";

const SIDE_CLASS =
  "mt-12 max-w-(--measure) lg:sticky lg:top-20 lg:row-span-2 lg:-m-1 lg:max-h-[calc(100dvh-8rem)] lg:self-start lg:overflow-y-auto lg:p-1";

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
  state: { detail },
  actions,
  announce,
  tryAgain,
  now,
}: Readonly<{
  item: Item;
  state: Extract<DetailState, { status: "ready" }>;
  actions: DetailActions;
  announce: (text: string) => void;
  tryAgain: RetryOpened;
  now: number;
}>) {
  const attribution = useXAttribution(item, detail);
  const visitor = useVisitor();
  const empty = visitor && detail.note.body === null && detail.highlights.items.length === 0;

  return (
    <HighlightsProvider item={item} view={detail.highlights} actions={actions} announce={announce}>
      <div className={READER_GRID_CLASS}>
        <div className={COLUMN_CLASS}>
          <ReaderDigest digest={detail.digest} comments={detail.comments} source={item.source} />
          {detail.repository === null ? null : (
            <RepositoryBlock repository={detail.repository} now={now} />
          )}
          <XAttributionScope value={attribution}>
            <Original item={item} detail={detail} reload={actions.reload} announce={announce} />
            <Comments item={item} detail={detail} announce={announce} tryAgain={tryAgain} />
          </XAttributionScope>
        </div>
        {empty ? null : (
          <aside aria-label={MINE_LABEL} className={SIDE_CLASS}>
            <ReaderMine item={item} detail={detail} noteSaved={actions.noteSaved} />
          </aside>
        )}
        <div className={`mt-12 empty:hidden lg:col-start-1 ${COLUMN_CLASS}`}>
          <Related entries={detail.related} />
        </div>
      </div>
    </HighlightsProvider>
  );
}
