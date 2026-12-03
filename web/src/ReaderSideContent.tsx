import { useLayoutEffect } from "react";
import { createPortal } from "react-dom";

import type { ItemDetail } from "../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { NOTHING } from "../../src/core/contract/nothing.ts";
import { NOTE_TITLE } from "../../src/core/contract/reader-text.ts";
import { useDemoMode } from "./database-context.ts";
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
  const demo = useDemoMode();
  const { node, beside, contents } = side;

  useDrawn(side);

  return node === null
    ? null
    : createPortal(
        <>
          {beside && contents.shown ? <Contents entries={contents.entries} ids={ids} /> : null}
          <HighlightList selectable={!demo && drawsMarkdown(detail)} />
          {demo ? (
            detail.note.body !== null && (
              <section className="rd-nt">
                <h3 className="rd-h">{NOTE_TITLE}</h3>
                <p className="nt-text" dir="auto">
                  {detail.note.body}
                </p>
              </section>
            )
          ) : (
            <NoteBox key={item.id} itemId={item.id} initial={detail.note} />
          )}
        </>,
        node,
      );
}
