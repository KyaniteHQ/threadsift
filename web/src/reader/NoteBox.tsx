import { useCallback, useId, useRef } from "react";

import type { NoteResponse, NoteView } from "../../../src/core/contract/note-contract.ts";
import { NOTE_TITLE } from "../../../src/core/contract/reader-text.ts";
import { blurOnEscape } from "../base/blur-on-escape.ts";
import { MAIN_BUTTON_CLASS } from "../kit/button-class.ts";
import { SettledAnnouncement } from "../kit/SettledAnnouncement.tsx";
import { NoteField } from "./NoteField.tsx";
import { NoteRefusals } from "./NoteRefusals.tsx";
import { SIDE_HEADING_CLASS } from "./reader-class.ts";
import { NOTE_PLACEHOLDER, NOTE_SAVE, NOTE_SAVED } from "./reader-text.ts";
import { useNote } from "./use-note.ts";
import type { NamedItem } from "./use-note.ts";

function Actions({
  offered,
  canSave,
  justSaved,
  save,
}: Readonly<{
  offered: boolean;
  canSave: boolean;
  justSaved: boolean;
  save: () => void;
}>) {
  return (
    <div className="mt-2 flex items-center empty:hidden">
      {offered ? (
        <button
          type="button"
          className={MAIN_BUTTON_CLASS}
          aria-disabled={!canSave || undefined}
          onClick={save}
        >
          {NOTE_SAVE}
        </button>
      ) : null}
      {justSaved ? (
        <span className="text-meta text-muted" aria-hidden="true">
          {NOTE_SAVED}
        </span>
      ) : null}
      <SettledAnnouncement text={justSaved ? NOTE_SAVED : ""} />
    </div>
  );
}

export function NoteBox({
  item,
  read,
  saved: savedAt,
}: Readonly<{ item: NamedItem; read: NoteView; saved: (itemRevision: number) => void }>) {
  const heading = useId();
  const field = useRef<HTMLTextAreaElement>(null);

  const saved = useCallback(
    ({ itemRevision }: NoteResponse) => {
      savedAt(itemRevision);
    },
    [savedAt],
  );

  const note = useNote(item, read, { field, saved });
  const { canSave, save } = note;
  const offered = note.dirty && !note.pending && !note.over;

  const saveFromButton = useCallback(() => {
    if (!canSave) return;

    save();
    field.current?.focus({ preventScroll: true });
  }, [canSave, save]);

  return (
    <section>
      <h2 id={heading} className={SIDE_HEADING_CLASS}>
        {NOTE_TITLE}
      </h2>
      <NoteField
        note={note}
        fieldRef={field}
        aria-labelledby={heading}
        placeholder={NOTE_PLACEHOLDER}
        data-note
        onKeyDown={blurOnEscape}
      />
      <Actions
        offered={offered}
        canSave={canSave}
        justSaved={note.justSaved}
        save={saveFromButton}
      />
      <NoteRefusals note={note} />
    </section>
  );
}
