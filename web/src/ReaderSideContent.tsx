import { useRef, useLayoutEffect } from "react";
import { createPortal } from "react-dom";

import type { ItemDetail } from "../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../src/core/contract/item-wire.ts";
import { NOTHING } from "../../src/core/contract/nothing.ts";
import { NOTE_TITLE } from "../../src/core/contract/reader-text.ts";
import { useVisitor } from "./database-context.ts";
import { HighlightList } from "./HighlightList.tsx";
import { NoteBox } from "./NoteBox.tsx";
import { useNoteArrival } from "./place-arrival.ts";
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

function PublicNote({ body }: Readonly<{ body: string }>) {
  const target = useRef<HTMLElement>(null);
  useNoteArrival(target);
  return (
    <section ref={target} tabIndex={-1} aria-label={NOTE_TITLE} className="rd-nt">
      <h3 className="rd-h">{NOTE_TITLE}</h3>
      <p className="nt-text" dir="auto">
        {body}
      </p>
    </section>
  );
}

export function ReaderSideContent({
  item,
  detail,
  side,
  ids,
  noteSaved,
}: Readonly<{
  item: Item;
  detail: ItemDetail;
  side: SideSlot;
  ids: SectionIds;
  noteSaved: (itemRevision: number) => void;
}>) {
  const visitor = useVisitor();
  const { node, beside, contents } = side;

  useDrawn(side);

  return node === null
    ? null
    : createPortal(
        <>
          {beside && contents.shown ? <Contents entries={contents.entries} ids={ids} /> : null}
          <HighlightList selectable={!visitor && drawsMarkdown(detail)} />
          {visitor ? (
            detail.note.body !== null && <PublicNote body={detail.note.body} />
          ) : (
            <NoteBox key={item.id} itemId={item.id} read={detail.note} saved={noteSaved} />
          )}
        </>,
        node,
      );
}
