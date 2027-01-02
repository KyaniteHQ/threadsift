import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { NOTE_TITLE } from "../../../src/core/contract/reader-text.ts";
import { UNKNOWN_LANGUAGE } from "../base/language.ts";
import { useVisitor } from "../data/database-context.ts";
import { HighlightList } from "./HighlightList.tsx";
import { NoteBox } from "./NoteBox.tsx";
import { drawsMarkdown } from "./ReaderOriginal.tsx";

function PublicNote({ body }: Readonly<{ body: string }>) {
  return (
    <section tabIndex={-1} aria-label={NOTE_TITLE} className="rd-nt">
      <h2 tabIndex={-1} className="rd-h">
        {NOTE_TITLE}
      </h2>
      <p className="nt-text" dir="auto" lang={UNKNOWN_LANGUAGE}>
        {body}
      </p>
    </section>
  );
}

export function ReaderMine({
  item,
  detail,
  noteSaved,
}: Readonly<{
  item: Item;
  detail: ItemDetail;
  noteSaved: (itemRevision: number) => void;
}>) {
  const visitor = useVisitor();

  return (
    <div className="rd-mine">
      <HighlightList selectable={!visitor && drawsMarkdown(detail)} />
      {visitor ? (
        detail.note.body !== null && <PublicNote body={detail.note.body} />
      ) : (
        <NoteBox key={item.id} item={item} read={detail.note} saved={noteSaved} />
      )}
    </div>
  );
}
