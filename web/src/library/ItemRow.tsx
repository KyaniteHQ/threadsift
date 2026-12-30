import { memo, useId, useRef } from "react";
import type { ComponentProps } from "react";

import type { Item } from "../../../src/core/contract/item-wire.ts";
import { OwnerOnly } from "../data/database-context.ts";
import { ItemArt } from "../frame/ItemArt.tsx";
import { useAttention } from "../store/use-attention.ts";
import type { Attention } from "../store/use-attention.ts";
import { RowHighlight, RowMeta, RowTopic } from "./ItemRowLines.tsx";
import { Status, rowIds } from "./ItemRowParts.tsx";
import { RowTitle } from "./ItemRowTitle.tsx";
import { RowMatch } from "./RowMatch.tsx";
import type { RowFound } from "./RowMatch.tsx";

const NO_WORDS: ReadonlyArray<string> = [];

type RowActions = Readonly<{
  attended: () => void;
  tryAgain: (item: Item) => void;
  open: (id: number) => void;
}>;

export const ItemRow = memo(function ItemRow({
  item,
  sort,
  now,
  found,
  cardImages,
  eager,
  attention,
  actions: { attended, tryAgain, open },
}: Pick<ComponentProps<typeof RowMeta>, "item" | "sort" | "now"> &
  Readonly<{
    found: RowFound | null;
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
      className={item.opened ? "it it-opened" : "it"}
      data-key={item.id}
      data-topic={item.digestTopicColor ?? "none"}
    >
      <OwnerOnly>
        <span className="it-dot" aria-hidden="true" />
      </OwnerOnly>
      <RowTitle item={item} ids={ids} link={link} open={open} words={found?.words ?? NO_WORDS} />
      <RowMeta item={item} sort={sort} now={now} id={ids.meta} />
      {found === null ? <RowHighlight item={item} /> : <RowMatch item={item} found={found} />}
      <Status item={item} ids={ids} tryAgain={tryAgain} />
      <RowTopic item={item} />
      {cardImages ? <ItemArt item={item} eager={eager} /> : null}
    </article>
  );
});
