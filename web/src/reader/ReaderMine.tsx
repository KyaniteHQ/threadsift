import type { ItemDetail } from "../../../src/core/contract/item-detail-wire.ts";
import type { Item } from "../../../src/core/contract/item-wire.ts";
import { NOTE_TITLE } from "../../../src/core/contract/reader-text.ts";
import { useVisitor } from "../data/database-context.ts";
import { NOTE_TEXT_CLASS } from "../kit/text-class.ts";
import { HighlightList } from "./HighlightList.tsx";
import { NoteBox } from "./NoteBox.tsx";
import { SIDE_HEADING_CLASS } from "./reader-class.ts";
import { drawsMarkdown } from "./ReaderOriginal.tsx";

function PublicNote({ body }: Readonly<{ body: string }>) {
  return (
    <section tabIndex={-1} aria-label={NOTE_TITLE} data-note>
      <h2 className={SIDE_HEADING_CLASS}>{NOTE_TITLE}</h2>
      <p className={NOTE_TEXT_CLASS} dir="auto">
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
    <div className="grid grid-cols-1 content-start gap-8">
      {visitor ? (
        detail.note.body !== null && <PublicNote body={detail.note.body} />
      ) : (
        <NoteBox key={item.id} item={item} read={detail.note} saved={noteSaved} />
      )}
      <HighlightList selectable={!visitor && drawsMarkdown(detail)} />
    </div>
  );
}
