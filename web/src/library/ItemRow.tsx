import { memo, useId, useRef } from "react";

import { coverTextOf } from "../../../src/core/contract/cover-text.ts";
import type { ItemSort, ReadingState } from "../../../src/core/contract/item-contract.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { OwnerOnly } from "../data/database-context.ts";
import { ItemArt } from "../frame/ItemArt.tsx";
import { useAttention } from "../store/use-attention.ts";
import type { Attention } from "../store/use-attention.ts";
import type { Mark } from "../store/use-marks.ts";
import { RowMeta, RowText, RowTopic } from "./ItemRowLines.tsx";
import { Status, rowIds } from "./ItemRowParts.tsx";
import { RowTitle } from "./ItemRowTitle.tsx";
import { ReadDot } from "./ReadDot.tsx";

export type RowActions = Readonly<{
  attended: () => void;
  tryAgain: (item: Item) => void;
  open: (id: number) => void;
  mark: Mark;
}>;

export const ItemRow = memo(function ItemRow({
  item,
  state,
  sort,
  now,
  cardImages,
  eager,
  attention,
  actions: { attended, tryAgain, open, mark },
}: Readonly<{
  item: Item;
  state: ReadingState;
  sort: ItemSort;
  now: number;
  cardImages: boolean;
  eager: boolean;
  attention: Attention;
  actions: RowActions;
}>) {
  const row = useRef<HTMLElement>(null);
  const link = useRef<HTMLAnchorElement>(null);
  const ids = rowIds(useId());
  useAttention(row, link, attention, attended);

  return (
    <article
      ref={row}
      className={state === "read" ? "it it-read" : "it"}
      data-key={item.id}
      data-topic={item.digestTopicColor ?? "none"}
    >
      <OwnerOnly>
        <ReadDot item={item} state={state} mark={mark} ids={ids} />
      </OwnerOnly>
      <RowTitle item={item} ids={ids} link={link} open={open} />
      <RowMeta item={item} state={state} sort={sort} now={now} id={ids.meta} />
      <RowText item={item} />
      <Status item={item} ids={ids} tryAgain={tryAgain} />
      <RowTopic item={item} />
      {cardImages ? (
        <ItemArt source={item.source} image={item.image} cover={coverTextOf(item)} eager={eager} />
      ) : null}
    </article>
  );
});
