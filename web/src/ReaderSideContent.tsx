import { useLayoutEffect } from "react";
import { createPortal } from "react-dom";

import type { ItemDetail } from "../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { NOTHING } from "../../src/core/contract/nothing.ts";
import { HighlightList } from "./HighlightList.tsx";
import { NoteBox } from "./NoteBox.tsx";
import type { SectionIds } from "./reader-sections.ts";
import { Contents } from "./ReaderContents.tsx";
import { drawsMarkdown } from "./ReaderOriginal.tsx";
import type { SideSlot } from "./side-column.ts";

function useDrawn({ node, draw }: Readonly<SideSlot>): void {
  useLayoutEffect(() => {
    if (node === null) return NOTHING;

    draw(true);

    return () => {
      draw(false);
    };
  }, [node, draw]);
}

export function ReaderSideContent({
  item,
  detail,
  side,
  ids,
}: Readonly<{ item: Item; detail: ItemDetail; side: SideSlot; ids: SectionIds }>) {
  const { node, beside, contents } = side;

  useDrawn(side);

  return node === null
    ? null
    : createPortal(
        <>
          {beside && contents.shown ? <Contents entries={contents.entries} ids={ids} /> : null}
          <HighlightList selectable={drawsMarkdown(detail)} />
          <NoteBox key={item.id} itemId={item.id} initial={detail.note} />
        </>,
        node,
      );
}
